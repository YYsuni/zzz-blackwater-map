//! Multi-sublayer Symmetric Chamfer matcher & exact surface height resolver.
//! Direct pure-Rust port of `vision-lab/matcher.py` using sparse SIMD-friendly template
//! accumulation and Rayon parallelism across slices.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use rayon::prelude::*;
use serde::Deserialize;

use super::features::MinimapFeatures;
use super::resize_area_f32;

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SliceOriginJson {
    x0: f64,
    z0: f64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SliceMetaJson {
    floor: i32,
    sublayer_id: String,
    sublayer_name: String,
    origin: SliceOriginJson,
    width: usize,
    height: usize,
    pixels_per_unit: f64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BBoxJson {
    pub min_x: f64,
    pub max_x: f64,
    pub min_z: f64,
    pub max_z: f64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SurfaceJson {
    pub id: String,
    pub floor: i32,
    pub sublayer_id: String,
    #[serde(default)]
    pub is_base: bool,
    pub top_y: f64,
    pub bbox: BBoxJson,
    pub outer: Vec<f64>,
    #[serde(default)]
    pub holes: Vec<Vec<f64>>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SlopeJson {
    pub id: String,
    pub floor: i32,
    pub sublayer_id: String,
    #[serde(default)]
    pub is_base: bool,
    pub vertices: [[f64; 3]; 3],
}

#[derive(Clone, Debug, Deserialize)]
struct GeometryDocJson {
    surfaces: Vec<SurfaceJson>,
    slopes: Vec<SlopeJson>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Vec3Json {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkEndpointJson {
    pub floor: i32,
    pub sublayer_id: String,
    pub surface_id: String,
    pub position: Vec3Json,
    #[serde(default)]
    pub walkable_anchor: Option<Vec3Json>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkJson {
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub kind: String,
    #[serde(default)]
    pub direction: String,
    #[serde(default)]
    pub navigable: bool,
    #[serde(default)]
    pub verification: String,
    pub from: LinkEndpointJson,
    pub to: LinkEndpointJson,
}

#[derive(Clone, Debug, Deserialize)]
struct LinksDocJson {
    links: Vec<LinkJson>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LootItemJson {
    pub floor: i32,
    pub sublayer_id: String,
    pub position: Vec3Json,
    #[serde(default)]
    pub room_name: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TacticalFeatureJson {
    pub id: String,
    #[serde(default)]
    pub category: String,
    pub floor: i32,
    pub sublayer_id: String,
    pub position: Vec3Json,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct FeaturesDocJson {
    #[serde(default)]
    loot_items: Vec<LootItemJson>,
    #[serde(default)]
    tactical_features: Vec<TacticalFeatureJson>,
}

pub struct SliceData {
    pub floor: i32,
    pub sublayer_id: String,
    pub sublayer_name: String,
    pub x0: f64,
    pub z0: f64,
    pub width: usize,
    pub height: usize,
    pub pixels_per_unit: f64,
    pub walkable: Vec<u8>,
    pub edges: Vec<u8>,
    /// `(v, u)` coordinates of all edge pixels (`edges > 0`).
    pub edge_yx: Vec<(f32, f32)>,
    pub distance: Vec<f32>,
    pub distance_trunc: Vec<f32>,
}

#[derive(Clone, Debug)]
pub struct MatchCandidate {
    pub floor: i32,
    pub sublayer_id: String,
    pub x: f64,
    pub z: f64,
    pub sym_chamfer: f64,
    pub fwd_chamfer: f64,
    pub rev_chamfer: f64,
    pub inlier_ratio: f64,
    pub margin_vs_runner_up: f64,
    pub confidence: f64,
    pub used_local_window: bool,
    pub u0: f64,
    pub v0: f64,
    pub scale_crop_to_slice: f64,
}

#[derive(Clone, Debug)]
pub struct SurfaceHit {
    pub surface_id: String,
    pub floor: i32,
    pub sublayer_id: String,
    pub y: f64,
    pub snapped_dist: f64,
}

fn point_in_polygon_xz(x: f64, z: f64, flat_xz: &[f64]) -> bool {
    let mut inside = false;
    let n = flat_xz.len() / 2;
    if n < 3 {
        return false;
    }
    let mut j = n - 1;
    for i in 0..n {
        let xi = flat_xz[2 * i];
        let zi = flat_xz[2 * i + 1];
        let xj = flat_xz[2 * j];
        let zj = flat_xz[2 * j + 1];
        if ((zi > z) != (zj > z)) && (x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi) {
            inside = !inside;
        }
        j = i;
    }
    inside
}

fn interpolate_slope_y(x: f64, z: f64, slope: &SlopeJson) -> Option<f64> {
    let [a, b, c] = slope.vertices;
    let det_t = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    if det_t.abs() < 1e-9 {
        return None;
    }
    let l1 = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det_t;
    let l2 = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det_t;
    let l3 = 1.0 - l1 - l2;
    if l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4 {
        return None;
    }
    Some(l1 * a[1] + l2 * b[1] + l3 * c[1])
}

#[inline]
fn dist_point_to_seg(px: f64, pz: f64, ax: f64, az: f64, bx: f64, bz: f64) -> f64 {
    let dx = bx - ax;
    let dz = bz - az;
    let len2 = dx * dx + dz * dz;
    if len2 < 1e-12 {
        return (px - ax).hypot(pz - az);
    }
    let t = (((px - ax) * dx + (pz - az) * dz) / len2).clamp(0.0, 1.0);
    (px - (ax + t * dx)).hypot(pz - (az + t * dz))
}

fn dist_to_polygon_edge(px: f64, pz: f64, flat_xz: &[f64]) -> f64 {
    let mut best = f64::INFINITY;
    let n = flat_xz.len() / 2;
    for i in 0..n {
        let j = (i + 1) % n;
        let d = dist_point_to_seg(
            px,
            pz,
            flat_xz[2 * i],
            flat_xz[2 * i + 1],
            flat_xz[2 * j],
            flat_xz[2 * j + 1],
        );
        if d < best {
            best = d;
        }
    }
    best
}

pub struct MapWorldIndex {
    pub data_root: PathBuf,
    pub map_version: String,
    pub max_chamfer_px: f32,
    pub slices: HashMap<String, SliceData>,
    pub slice_ids_sorted: Vec<String>,
    pub surfaces_by_sub: HashMap<String, Vec<SurfaceJson>>,
    pub slopes_by_sub: HashMap<String, Vec<SlopeJson>>,
    pub verified_links: Vec<LinkJson>,
    pub loot_items: Vec<LootItemJson>,
    pub tactical_features: Vec<TacticalFeatureJson>,
}

impl MapWorldIndex {
    pub fn load(data_root: &Path, map_version: &str, max_chamfer_px: f32) -> Result<Self, String> {
        let slices_dir = data_root
            .join("generated")
            .join("blackwater")
            .join(map_version)
            .join("slices");
        let bundle_dir = data_root
            .join("maps")
            .join("blackwater")
            .join(map_version);

        if !slices_dir.is_dir() {
            return Err(format!("slices dir not found: {}", slices_dir.display()));
        }
        if !bundle_dir.is_dir() {
            return Err(format!("map bundle dir not found: {}", bundle_dir.display()));
        }

        let mut slice_dirs: Vec<PathBuf> = fs::read_dir(&slices_dir)
            .map_err(|e| format!("read slices_dir failed: {e}"))?
            .filter_map(|e| e.ok().map(|de| de.path()))
            .filter(|p| p.is_dir())
            .collect();
        slice_dirs.sort();

        let mut slices = HashMap::new();
        let mut slice_ids_sorted = Vec::new();
        for dir in slice_dirs {
            let meta_raw = fs::read_to_string(dir.join("slice.json"))
                .map_err(|e| format!("read slice.json in {} failed: {e}", dir.display()))?;
            let meta: SliceMetaJson = serde_json::from_str(&meta_raw)
                .map_err(|e| format!("parse slice.json in {} failed: {e}", dir.display()))?;

            let walk_img = image::open(dir.join("walkable.png"))
                .map_err(|e| format!("open walkable.png in {} failed: {e}", dir.display()))?
                .to_luma8();
            let edge_img = image::open(dir.join("edges.png"))
                .map_err(|e| format!("open edges.png in {} failed: {e}", dir.display()))?
                .to_luma8();
            let dist_bytes = fs::read(dir.join("distance.f32"))
                .map_err(|e| format!("read distance.f32 in {} failed: {e}", dir.display()))?;

            let expected = meta.width * meta.height;
            if dist_bytes.len() != expected * 4 {
                return Err(format!(
                    "distance.f32 size mismatch in {}: got {}, expected {}",
                    dir.display(),
                    dist_bytes.len(),
                    expected * 4
                ));
            }
            let mut distance = Vec::with_capacity(expected);
            let mut distance_trunc = Vec::with_capacity(expected);
            for chunk in dist_bytes.as_chunks::<4>().0 {
                let v = f32::from_le_bytes(*chunk);
                distance.push(v);
                distance_trunc.push(v.min(max_chamfer_px));
            }

            let edges = edge_img.into_raw();
            let walkable = walk_img.into_raw();
            let mut edge_yx = Vec::new();
            for y in 0..meta.height {
                let row_off = y * meta.width;
                for x in 0..meta.width {
                    if edges[row_off + x] > 0 {
                        edge_yx.push((y as f32, x as f32));
                    }
                }
            }

            let dir_name = dir
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or(&meta.sublayer_id)
                .to_string();
            slice_ids_sorted.push(dir_name.clone());
            slices.insert(
                dir_name,
                SliceData {
                    floor: meta.floor,
                    sublayer_id: meta.sublayer_id,
                    sublayer_name: meta.sublayer_name,
                    x0: meta.origin.x0,
                    z0: meta.origin.z0,
                    width: meta.width,
                    height: meta.height,
                    pixels_per_unit: meta.pixels_per_unit,
                    walkable,
                    edges,
                    edge_yx,
                    distance,
                    distance_trunc,
                },
            );
        }

        let geom_raw = fs::read_to_string(bundle_dir.join("geometry.json"))
            .map_err(|e| format!("read geometry.json failed: {e}"))?;
        let geom_doc: GeometryDocJson = serde_json::from_str(&geom_raw)
            .map_err(|e| format!("parse geometry.json failed: {e}"))?;

        let mut surfaces_by_sub: HashMap<String, Vec<SurfaceJson>> = HashMap::new();
        for s in geom_doc.surfaces {
            if !s.is_base {
                surfaces_by_sub
                    .entry(s.sublayer_id.clone())
                    .or_default()
                    .push(s);
            }
        }
        let mut slopes_by_sub: HashMap<String, Vec<SlopeJson>> = HashMap::new();
        for sl in geom_doc.slopes {
            if !sl.is_base {
                slopes_by_sub
                    .entry(sl.sublayer_id.clone())
                    .or_default()
                    .push(sl);
            }
        }

        let links_raw = fs::read_to_string(bundle_dir.join("links.json"))
            .map_err(|e| format!("read links.json failed: {e}"))?;
        let links_doc: LinksDocJson = serde_json::from_str(&links_raw)
            .map_err(|e| format!("parse links.json failed: {e}"))?;
        let verified_links: Vec<LinkJson> = links_doc
            .links
            .into_iter()
            .filter(|lk| {
                lk.navigable
                    && lk.verification != "unverified"
                    && lk.verification != "visual-confirmed-mechanism-pending"
            })
            .collect();

        let (loot_items, tactical_features) =
            match fs::read_to_string(bundle_dir.join("features.json")) {
                Ok(raw) => match serde_json::from_str::<FeaturesDocJson>(&raw) {
                    Ok(doc) => (doc.loot_items, doc.tactical_features),
                    Err(_) => (Vec::new(), Vec::new()),
                },
                Err(_) => (Vec::new(), Vec::new()),
            };

        Ok(Self {
            data_root: data_root.to_path_buf(),
            map_version: map_version.to_string(),
            max_chamfer_px,
            slices,
            slice_ids_sorted,
            surfaces_by_sub,
            slopes_by_sub,
            verified_links,
            loot_items,
            tactical_features,
        })
    }

    pub fn resolve_surface(
        &self,
        floor: i32,
        sublayer_id: &str,
        x: f64,
        z: f64,
        prev_y: Option<f64>,
        snap_tolerance: f64,
    ) -> Option<SurfaceHit> {
        let mut hits: Vec<SurfaceHit> = Vec::new();
        if let Some(surfs) = self.surfaces_by_sub.get(sublayer_id) {
            for s in surfs {
                if s.floor != floor {
                    continue;
                }
                if x < s.bbox.min_x || x > s.bbox.max_x || z < s.bbox.min_z || z > s.bbox.max_z {
                    continue;
                }
                if !point_in_polygon_xz(x, z, &s.outer) {
                    continue;
                }
                if s.holes.iter().any(|h| point_in_polygon_xz(x, z, h)) {
                    continue;
                }
                hits.push(SurfaceHit {
                    surface_id: s.id.clone(),
                    floor,
                    sublayer_id: sublayer_id.to_string(),
                    y: s.top_y,
                    snapped_dist: 0.0,
                });
            }
        }
        if let Some(slopes) = self.slopes_by_sub.get(sublayer_id) {
            for sl in slopes {
                if sl.floor != floor {
                    continue;
                }
                if let Some(sy) = interpolate_slope_y(x, z, sl) {
                    hits.push(SurfaceHit {
                        surface_id: sl.id.clone(),
                        floor,
                        sublayer_id: sublayer_id.to_string(),
                        y: sy,
                        snapped_dist: 0.0,
                    });
                }
            }
        }

        if hits.len() == 1 {
            return Some(hits.remove(0));
        }
        if hits.len() > 1 {
            if let Some(py) = prev_y {
                hits.sort_by(|a, b| (a.y - py).abs().total_cmp(&(b.y - py).abs()));
                return Some(hits.remove(0));
            }
            hits.sort_by(|a, b| {
                let sa = if a.surface_id.starts_with("slope-") { 0 } else { 1 };
                let sb = if b.surface_id.starts_with("slope-") { 0 } else { 1 };
                sa.cmp(&sb).then_with(|| a.y.total_cmp(&b.y))
            });
            return Some(hits.remove(0));
        }

        let mut best: Option<(f64, SurfaceHit)> = None;
        if let Some(surfs) = self.surfaces_by_sub.get(sublayer_id) {
            for s in surfs {
                if s.floor != floor {
                    continue;
                }
                let mut d = dist_to_polygon_edge(x, z, &s.outer);
                for h in &s.holes {
                    let dh = dist_to_polygon_edge(x, z, h);
                    if dh < d {
                        d = dh;
                    }
                }
                if d <= snap_tolerance && best.as_ref().is_none_or(|(bd, _)| d < *bd) {
                    best = Some((
                        d,
                        SurfaceHit {
                            surface_id: s.id.clone(),
                            floor,
                            sublayer_id: sublayer_id.to_string(),
                            y: s.top_y,
                            snapped_dist: d,
                        },
                    ));
                }
            }
        }
        if let Some(slopes) = self.slopes_by_sub.get(sublayer_id) {
            for sl in slopes {
                if sl.floor != floor {
                    continue;
                }
                let v = sl.vertices;
                let tri = [v[0][0], v[0][2], v[1][0], v[1][2], v[2][0], v[2][2]];
                let d = dist_to_polygon_edge(x, z, &tri);
                if d <= snap_tolerance && best.as_ref().is_none_or(|(bd, _)| d < *bd) {
                    let avg_y = (v[0][1] + v[1][1] + v[2][1]) / 3.0;
                    best = Some((
                        d,
                        SurfaceHit {
                            surface_id: sl.id.clone(),
                            floor,
                            sublayer_id: sublayer_id.to_string(),
                            y: avg_y,
                            snapped_dist: d,
                        },
                    ));
                }
            }
        }
        best.map(|(_, h)| h)
    }

    pub fn find_nearby_link(
        &self,
        floor: i32,
        sublayer_id: &str,
        x: f64,
        z: f64,
        max_dist: f64,
    ) -> Option<(&LinkJson, &str)> {
        let mut best: Option<(f64, &LinkJson, &str)> = None;
        for lk in &self.verified_links {
            let pairs = [
                (&lk.from, &lk.to, false),
                (&lk.to, &lk.from, lk.direction == "one_way"),
            ];
            for (ep, other, skip) in pairs {
                if skip || ep.floor != floor || ep.sublayer_id != sublayer_id {
                    continue;
                }
                let anchor = ep.walkable_anchor.as_ref().unwrap_or(&ep.position);
                let pos = &ep.position;
                let d = (x - anchor.x)
                    .hypot(z - anchor.z)
                    .min((x - pos.x).hypot(z - pos.z));
                if d <= max_dist && best.as_ref().is_none_or(|(bd, _, _)| d < *bd) {
                    best = Some((d, lk, other.sublayer_id.as_str()));
                }
            }
        }
        best.map(|(_, lk, other)| (lk, other))
    }
}

fn score_alignment_detail(
    sl: &SliceData,
    feats: &MinimapFeatures,
    u0: f64,
    v0: f64,
    f_scale: f64,
    fwd_chamfer: f64,
) -> (f64, f64, f64) {
    let max_rev_px = 12.0f32;
    let cw = feats.crop_bgr.width;
    let ch = feats.crop_bgr.height;
    let cw_lim = (cw as f64) - 1.0;
    let ch_lim = (ch as f64) - 1.0;
    let inv_scale = 1.0 / f_scale;

    let mut n_vis = 0usize;
    let mut sum_dist = 0.0f64;
    let mut inliers = 0usize;

    for &(ey, ex) in &sl.edge_yx {
        let cxe = (ex as f64 - u0) * inv_scale;
        let cye = (ey as f64 - v0) * inv_scale;
        if cxe < 0.0 || cxe >= cw_lim || cye < 0.0 || cye >= ch_lim {
            continue;
        }
        let cxi = cxe.round() as usize;
        let cyi = cye.round() as usize;
        if cxi >= cw || cyi >= ch {
            continue;
        }
        let idx = cyi * cw + cxi;
        if !feats.valid_mask[idx] {
            continue;
        }
        let d = feats.obs_dt[idx];
        n_vis += 1;
        sum_dist += d.min(max_rev_px) as f64;
        if d <= 3.0 {
            inliers += 1;
        }
    }

    if n_vis < 15 {
        return (0.65 * 5.0 + 0.35 * fwd_chamfer, 10.0, 0.0);
    }
    let rev = (sum_dist / n_vis as f64) * f_scale;
    let inlier_ratio = inliers as f64 / n_vis as f64;
    let fwd_robust = if inlier_ratio >= 0.78 && rev <= 1.65 {
        fwd_chamfer.min(2.55)
    } else if inlier_ratio >= 0.62 && rev <= 1.35 {
        fwd_chamfer.min(2.75)
    } else if inlier_ratio >= 0.50 && rev <= 1.55 {
        fwd_chamfer.min(3.30)
    } else {
        fwd_chamfer
    };
    let sym = 0.62 * rev + 0.38 * fwd_robust;
    (sym, rev, inlier_ratio)
}

fn sym_to_confidence(sym_chamfer: f64, inlier_ratio: f64, margin: f64, edge_count: usize) -> f64 {
    if edge_count < 30 {
        return 0.0;
    }
    let chamfer_q = (1.0 - (sym_chamfer - 0.65) / 1.85).clamp(0.0, 1.0);
    let inlier_q = ((inlier_ratio - 0.25) / 0.65).clamp(0.0, 1.0);
    let margin_q = (margin / 1.2).clamp(0.0, 1.0);
    let edge_q = ((edge_count as f64 - 25.0) / 120.0).clamp(0.2, 1.0);
    let score = (0.48 * chamfer_q + 0.27 * inlier_q + 0.25 * margin_q) * (0.7 + 0.3 * edge_q);
    score.clamp(0.0, 1.0)
}

/// Exact sparse binary `TM_CCORR` correlation (`res[y][x] = sum_{(dy,dx) in offsets} dp[y+dy][x+dx]`).
/// Auto-vectorizes cleanly across each output row via LLVM SIMD.
fn sparse_correlate_f32(
    dp: &[f32],
    dp_w: usize,
    dp_h: usize,
    tw: usize,
    th: usize,
    offsets: &[(usize, usize)],
) -> (Vec<f32>, usize, usize) {
    let out_w = dp_w + 1 - tw;
    let out_h = dp_h + 1 - th;
    let mut res = vec![0.0f32; out_w * out_h];
    for &(dy, dx) in offsets {
        for y in 0..out_h {
            let src_off = (y + dy) * dp_w + dx;
            let dst_off = y * out_w;
            let src_row = &dp[src_off..src_off + out_w];
            let dst_row = &mut res[dst_off..dst_off + out_w];
            for (acc, &val) in dst_row.iter_mut().zip(src_row.iter()) {
                *acc += val;
            }
        }
    }
    (res, out_w, out_h)
}

struct SingleSliceMatch {
    sym: f64,
    fwd: f64,
    rev: f64,
    inlier_ratio: f64,
    wx: f64,
    wz: f64,
    u0: f64,
    v0: f64,
    f_scale: f64,
}

fn match_single_slice(
    sl: &SliceData,
    feats: &MinimapFeatures,
    ppu: f64,
    search_center_xz: Option<(f64, f64)>,
    search_radius_units: f64,
) -> Option<SingleSliceMatch> {
    let eff_ppu = ppu * feats.scale_factor.max(1e-3);
    let f_scale = sl.pixels_per_unit / eff_ppu;
    let tw = ((feats.crop_bgr.width as f64 * f_scale).round() as usize).max(3);
    let th = ((feats.crop_bgr.height as f64 * f_scale).round() as usize).max(3);

    let wall_f32: Vec<f32> = feats
        .wall_edges
        .iter()
        .map(|&b| if b { 1.0f32 } else { 0.0f32 })
        .collect();
    let ws = resize_area_f32(&wall_f32, feats.crop_bgr.width, feats.crop_bgr.height, tw, th);

    let mut offsets: Vec<(usize, usize)> = Vec::new();
    for y in 0..th {
        let row_off = y * tw;
        for x in 0..tw {
            if ws[row_off + x] > 0.12 {
                offsets.push((y, x));
            }
        }
    }
    let cnt = offsets.len() as f32;
    if cnt < 18.0 {
        return None;
    }

    let (dp, dp_w, dp_h, base_u0, base_v0) = if let Some((cx, cz)) = search_center_xz {
        let su = (cx - sl.x0) * sl.pixels_per_unit;
        let sv = (cz - sl.z0) * sl.pixels_per_unit;
        let margin_px = (search_radius_units * sl.pixels_per_unit).ceil() as isize;
        let tcx = feats.lcx * f_scale;
        let tcy = feats.lcy * f_scale;
        let u0_min = (su - tcx).floor() as isize - margin_px;
        let u0_max = (su - tcx).ceil() as isize + margin_px;
        let v0_min = (sv - tcy).floor() as isize - margin_px;
        let v0_max = (sv - tcy).ceil() as isize + margin_px;

        let req_u1 = u0_min;
        let req_u2 = u0_max + tw as isize;
        let req_v1 = v0_min;
        let req_v2 = v0_max + th as isize;
        let sub_w = (req_u2 - req_u1) as usize;
        let sub_h = (req_v2 - req_v1) as usize;
        let src_u1 = req_u1.max(0);
        let src_u2 = req_u2.min(sl.width as isize);
        let src_v1 = req_v1.max(0);
        let src_v2 = req_v2.min(sl.height as isize);
        if src_u2 <= src_u1 || src_v2 <= src_v1 {
            return None;
        }
        let mut dp = vec![16.0f32; sub_w * sub_h];
        let copy_w = (src_u2 - src_u1) as usize;
        let dst_x0 = (src_u1 - req_u1) as usize;
        for sv_i in (src_v1 as usize)..(src_v2 as usize) {
            let dv_i = (sv_i as isize - req_v1) as usize;
            let s_off = sv_i * sl.width + src_u1 as usize;
            let d_off = dv_i * sub_w + dst_x0;
            dp[d_off..d_off + copy_w].copy_from_slice(&sl.distance_trunc[s_off..s_off + copy_w]);
        }
        (dp, sub_w, sub_h, u0_min as f64, v0_min as f64)
    } else {
        let pad = tw.max(th) / 2 + 2;
        let pw = sl.width + 2 * pad;
        let ph = sl.height + 2 * pad;
        let mut dp = vec![16.0f32; pw * ph];
        for y in 0..sl.height {
            let s_off = y * sl.width;
            let d_off = (y + pad) * pw + pad;
            dp[d_off..d_off + sl.width].copy_from_slice(&sl.distance_trunc[s_off..s_off + sl.width]);
        }
        (dp, pw, ph, -(pad as f64), -(pad as f64))
    };

    if dp_w < tw || dp_h < th {
        return None;
    }

    let (res, out_w, out_h) = sparse_correlate_f32(&dp, dp_w, dp_h, tw, th, &offsets);
    let inv_cnt = 1.0 / cnt;
    let mut work: Vec<f32> = res.iter().map(|&v| v * inv_cnt).collect();

    let sup_r = ((6.0 * sl.pixels_per_unit).round() as isize).max(6);
    let mut best: Option<(f64, SingleSliceMatch)> = None;

    for _ in 0..5 {
        let mut min_val = f32::INFINITY;
        let mut min_idx = 0usize;
        for (idx, &v) in work.iter().enumerate() {
            if v < min_val {
                min_val = v;
                min_idx = idx;
            }
        }
        if min_val >= 6.0 && best.is_some() {
            break;
        }
        let ml_x = (min_idx % out_w) as isize;
        let ml_y = (min_idx / out_w) as isize;
        let u0 = base_u0 + ml_x as f64;
        let v0 = base_v0 + ml_y as f64;
        let fwd = min_val as f64;
        let (sym, rev, inlier_ratio) = score_alignment_detail(sl, feats, u0, v0, f_scale, fwd);
        let wx = sl.x0 + (u0 + feats.lcx * f_scale) / sl.pixels_per_unit;
        let wz = sl.z0 + (v0 + feats.lcy * f_scale) / sl.pixels_per_unit;

        let pu = ((wx - sl.x0) * sl.pixels_per_unit).round() as isize;
        let pv = ((wz - sl.z0) * sl.pixels_per_unit).round() as isize;
        let mut on_walk = false;
        if pu >= 0 && (pu as usize) < sl.width && pv >= 0 && (pv as usize) < sl.height {
            let y1w = (pv - 2).max(0) as usize;
            let y2w = (pv + 3).min(sl.height as isize) as usize;
            let x1w = (pu - 2).max(0) as usize;
            let x2w = (pu + 3).min(sl.width as isize) as usize;
            'walk_check: for wy in y1w..y2w {
                for wx_i in x1w..x2w {
                    if sl.walkable[wy * sl.width + wx_i] > 0 {
                        on_walk = true;
                        break 'walk_check;
                    }
                }
            }
        }
        let rank_sym = if on_walk { sym } else { sym + 1.8 };
        if best.as_ref().is_none_or(|(br, _)| rank_sym < *br) {
            best = Some((
                rank_sym,
                SingleSliceMatch {
                    sym,
                    fwd,
                    rev,
                    inlier_ratio,
                    wx,
                    wz,
                    u0,
                    v0,
                    f_scale,
                },
            ));
        }

        let sx1 = (ml_x - sup_r).max(0) as usize;
        let sx2 = (ml_x + sup_r + 1).min(out_w as isize) as usize;
        let sy1 = (ml_y - sup_r).max(0) as usize;
        let sy2 = (ml_y + sup_r + 1).min(out_h as isize) as usize;
        for sy in sy1..sy2 {
            let row_off = sy * out_w;
            for sx in sx1..sx2 {
                work[row_off + sx] = 99.0;
            }
        }
    }

    best.map(|(_, m)| m)
}

#[allow(clippy::too_many_arguments)]
pub fn match_frame(
    index: &MapWorldIndex,
    feats: &MinimapFeatures,
    ppu: f64,
    preferred_sublayer: Option<&str>,
    predicted_xz: Option<(f64, f64)>,
    local_radius_units: f64,
    local_accept_sym: f64,
    candidate_sublayers: Option<&[String]>,
) -> Option<MatchCandidate> {
    if feats.edge_count < 20 {
        return None;
    }

    // 1. Fast local tracking window around Kalman prediction
    if let (Some(sub), Some(pred)) = (preferred_sublayer, predicted_xz) {
        if let Some(sl) = index.slices.get(sub) {
            if let Some(local) = match_single_slice(sl, feats, ppu, Some(pred), local_radius_units)
            {
                if local.sym <= local_accept_sym {
                    let est_margin = (2.5 - local.sym).max(0.0);
                    let conf = sym_to_confidence(
                        local.sym,
                        local.inlier_ratio,
                        est_margin,
                        feats.edge_count,
                    );
                    return Some(MatchCandidate {
                        floor: sl.floor,
                        sublayer_id: sl.sublayer_id.clone(),
                        x: local.wx,
                        z: local.wz,
                        sym_chamfer: local.sym,
                        fwd_chamfer: local.fwd,
                        rev_chamfer: local.rev,
                        inlier_ratio: local.inlier_ratio,
                        margin_vs_runner_up: est_margin,
                        confidence: conf,
                        used_local_window: true,
                        u0: local.u0,
                        v0: local.v0,
                        scale_crop_to_slice: local.f_scale,
                    });
                }
            }
        }
    }

    // 2. Global search across candidate_sublayers (or all 9 sublayers) in parallel
    let sub_ids: &[String] = match candidate_sublayers {
        Some(list) if !list.is_empty() => list,
        _ => &index.slice_ids_sorted,
    };

    let mut scored: Vec<(f64, &SliceData, SingleSliceMatch)> = sub_ids
        .par_iter()
        .filter_map(|sid| {
            let sl = index.slices.get(sid)?;
            let out = match_single_slice(sl, feats, ppu, None, 16.0)?;
            Some((out.sym, sl, out))
        })
        .collect();

    if scored.is_empty() {
        return None;
    }
    scored.sort_by(|a, b| a.0.total_cmp(&b.0));

    let runner_sym = if scored.len() > 1 {
        scored[1].0
    } else {
        scored[0].0 + 2.0
    };
    let (best_sym, best_sl, best_out) = scored.remove(0);
    let margin = runner_sym - best_sym;
    let conf = sym_to_confidence(
        best_out.sym,
        best_out.inlier_ratio,
        margin,
        feats.edge_count,
    );

    Some(MatchCandidate {
        floor: best_sl.floor,
        sublayer_id: best_sl.sublayer_id.clone(),
        x: best_out.wx,
        z: best_out.wz,
        sym_chamfer: best_out.sym,
        fwd_chamfer: best_out.fwd,
        rev_chamfer: best_out.rev,
        inlier_ratio: best_out.inlier_ratio,
        margin_vs_runner_up: margin,
        confidence: conf,
        used_local_window: false,
        u0: best_out.u0,
        v0: best_out.v0,
        scale_crop_to_slice: best_out.f_scale,
    })
}
