//! Rolling & offline tactical route optimizer for Blackwater Base localization runs.
//! Direct pure-Rust port of `vision-lab/route_optimizer.py`.

use std::cmp::Ordering;
use std::collections::{BinaryHeap, HashMap, HashSet};

use chrono::{DateTime, Utc};
use serde::Serialize;

use super::matcher::{LootItemJson, MapWorldIndex, SliceData, TacticalFeatureJson};
use super::tracker::PlayerPoseEvent;
use super::{dilate_box_bool, distance_transform_l2, resize_area_f32};

fn sublayer_name_zh(id: &str) -> &str {
    match id {
        "1f-main" => "1F 主能源层",
        "1f-hub-mid" => "1F 枢纽中层",
        "1f-hub-upper" => "1F 枢纽上层",
        "1f-lower" => "1F 底层通道",
        "2f-lower" => "2F 实验下层",
        "2f-upper" => "2F 实验上层",
        "2f-vip" => "2F 顶层走廊",
        "3f-manor" => "3F 阿塔庄园",
        "3f-memory" => "3F 记忆展厅",
        other => other,
    }
}

#[inline]
fn round_to(v: f64, decimals: i32) -> f64 {
    let f = 10f64.powi(decimals);
    (v * f).round() / f
}

#[derive(Clone, Debug)]
struct RawPoint {
    seq: u64,
    t_ms: i64,
    floor: i32,
    sublayer_id: String,
    surface_id: String,
    x: f64,
    y: f64,
    z: f64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteVertex {
    pub floor: i32,
    pub sublayer_id: String,
    pub surface_id: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub t_ms: i64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StopMarker {
    pub id: String,
    pub kind: String,
    pub label: String,
    pub detail: String,
    pub floor: i32,
    pub sublayer_id: String,
    pub surface_id: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub start_ms: i64,
    pub end_ms: i64,
    pub duration_sec: f64,
    pub path_length: f64,
    pub radius: f64,
}

#[derive(Clone, Debug, Serialize)]
pub struct RoutePos3 {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteTransition {
    pub link_id: String,
    pub name: String,
    pub kind: String,
    pub from_floor: i32,
    pub from_sublayer_id: String,
    pub from_pos: RoutePos3,
    pub to_floor: i32,
    pub to_sublayer_id: String,
    pub to_pos: RoutePos3,
    pub t_ms: i64,
    #[serde(skip_serializing)]
    chunk_idx: Option<usize>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteStats {
    pub raw_points: usize,
    pub settled_points: usize,
    pub duration_sec: f64,
    pub floors: Vec<i32>,
    pub stop_count: usize,
    pub transition_count: usize,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PolishedTrail {
    pub mode: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session_id: Option<String>,
    pub settled_segments: Vec<Vec<RouteVertex>>,
    pub live_segments: Vec<Vec<RouteVertex>>,
    pub stops: Vec<StopMarker>,
    pub transitions: Vec<RouteTransition>,
    pub stats: RouteStats,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimelineEntry {
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub link_id: Option<String>,
    pub label: String,
    pub floor: i32,
    pub sublayer_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub to_floor: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub to_sublayer_id: Option<String>,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub t_ms: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration_sec: Option<f64>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedRouteDoc {
    pub schema_version: &'static str,
    pub id: String,
    pub map_id: &'static str,
    pub map_version: String,
    pub title: String,
    pub description: String,
    pub source: String,
    pub created_at: String,
    pub stats: RouteStats,
    pub segments: Vec<Vec<RouteVertex>>,
    pub stops: Vec<StopMarker>,
    pub transitions: Vec<RouteTransition>,
    pub timeline: Vec<TimelineEntry>,
}

struct CachedGrid {
    w: usize,
    h: usize,
    walk: Vec<bool>,
    dt: Vec<f32>,
    eff_ppu: f64,
}

#[derive(Copy, Clone)]
struct HeapItem {
    f: f64,
    idx: usize,
}

impl PartialEq for HeapItem {
    fn eq(&self, other: &Self) -> bool {
        self.idx == other.idx && self.f == other.f
    }
}
impl Eq for HeapItem {}
impl PartialOrd for HeapItem {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}
impl Ord for HeapItem {
    fn cmp(&self, other: &Self) -> Ordering {
        other.f.total_cmp(&self.f).then_with(|| other.idx.cmp(&self.idx))
    }
}

pub struct WalkableGridRouter {
    ds: usize,
    grids: HashMap<String, CachedGrid>,
}

impl WalkableGridRouter {
    pub fn new(index: &MapWorldIndex, downsample: usize) -> Self {
        let ds = downsample.max(1);
        let mut grids = HashMap::new();
        for (sid, sl) in &index.slices {
            let gh = (sl.height / ds).max(4);
            let gw = (sl.width / ds).max(4);
            let walk_bool: Vec<bool> = sl.walkable.iter().map(|&v| v > 0).collect();
            let walk_dil = dilate_box_bool(&walk_bool, sl.width, sl.height, 3);
            let walk_f32: Vec<f32> = walk_dil
                .iter()
                .map(|&b| if b { 1.0f32 } else { 0.0f32 })
                .collect();
            let resized = resize_area_f32(&walk_f32, sl.width, sl.height, gw, gh);
            let walk_ds: Vec<bool> = resized.iter().map(|&v| v > 0.15).collect();
            // Clearance from nearest non-walkable wall cell (`distance_transform_l2` measures dist to `true`, so pass `!walk_ds`)
            let non_walk: Vec<bool> = walk_ds.iter().map(|&b| !b).collect();
            let dt_ds = distance_transform_l2(&non_walk, gw, gh);
            let eff_ppu = sl.pixels_per_unit * (gw as f64 / sl.width as f64);
            grids.insert(
                sid.clone(),
                CachedGrid {
                    w: gw,
                    h: gh,
                    walk: walk_ds,
                    dt: dt_ds,
                    eff_ppu,
                },
            );
        }
        Self { ds, grids }
    }

    fn snap_walkable(grid: &CachedGrid, gx: isize, gy: isize, max_r: isize) -> Option<(usize, usize)> {
        let w = grid.w as isize;
        let h = grid.h as isize;
        let gx = gx.clamp(0, w - 1);
        let gy = gy.clamp(0, h - 1);
        if grid.walk[(gy as usize) * grid.w + (gx as usize)] {
            return Some((gx as usize, gy as usize));
        }
        for r in 1..=max_r {
            let mut best: Option<(i64, usize, usize)> = None;
            for dy in -r..=r {
                let ny = gy + dy;
                if ny < 0 || ny >= h {
                    continue;
                }
                for dx in -r..=r {
                    if dx.abs() != r && dy.abs() != r {
                        continue;
                    }
                    let nx = gx + dx;
                    if nx >= 0 && nx < w && grid.walk[(ny as usize) * grid.w + (nx as usize)] {
                        let d2 = (dx * dx + dy * dy) as i64;
                        if best.is_none_or(|(bd, _, _)| d2 < bd) {
                            best = Some((d2, nx as usize, ny as usize));
                        }
                    }
                }
            }
            if let Some((_, bx, by)) = best {
                return Some((bx, by));
            }
        }
        None
    }

    fn line_walkable(grid: &CachedGrid, x0: usize, y0: usize, x1: usize, y1: usize) -> bool {
        let steps = (x1 as isize - x0 as isize)
            .abs()
            .max((y1 as isize - y0 as isize).abs());
        if steps <= 1 {
            return true;
        }
        for i in 1..steps {
            let t = i as f64 / steps as f64;
            let x = (x0 as f64 + (x1 as f64 - x0 as f64) * t).round() as usize;
            let y = (y0 as f64 + (y1 as f64 - y0 as f64) * t).round() as usize;
            if x >= grid.w || y >= grid.h || !grid.walk[y * grid.w + x] {
                return false;
            }
        }
        true
    }

    pub fn is_segment_walkable(
        &self,
        index: &MapWorldIndex,
        sublayer_id: &str,
        a_xz: (f64, f64),
        b_xz: (f64, f64),
    ) -> bool {
        let (Some(sl), Some(grid)) = (index.slices.get(sublayer_id), self.grids.get(sublayer_id))
        else {
            return false;
        };
        let x0 = (((a_xz.0 - sl.x0) * grid.eff_ppu).round() as isize)
            .clamp(0, grid.w as isize - 1) as usize;
        let y0 = (((a_xz.1 - sl.z0) * grid.eff_ppu).round() as isize)
            .clamp(0, grid.h as isize - 1) as usize;
        let x1 = (((b_xz.0 - sl.x0) * grid.eff_ppu).round() as isize)
            .clamp(0, grid.w as isize - 1) as usize;
        let y1 = (((b_xz.1 - sl.z0) * grid.eff_ppu).round() as isize)
            .clamp(0, grid.h as isize - 1) as usize;
        Self::line_walkable(grid, x0, y0, x1, y1)
    }

    pub fn find_path(
        &self,
        index: &MapWorldIndex,
        sublayer_id: &str,
        start_xz: (f64, f64),
        goal_xz: (f64, f64),
        max_expansions: usize,
    ) -> Option<Vec<(f64, f64)>> {
        let sl: &SliceData = index.slices.get(sublayer_id)?;
        let grid = self.grids.get(sublayer_id)?;
        let w = grid.w;
        let h = grid.h;

        let sx = ((start_xz.0 - sl.x0) * grid.eff_ppu).round() as isize;
        let sy = ((start_xz.1 - sl.z0) * grid.eff_ppu).round() as isize;
        let gx = ((goal_xz.0 - sl.x0) * grid.eff_ppu).round() as isize;
        let gy = ((goal_xz.1 - sl.z0) * grid.eff_ppu).round() as isize;

        let (sx0, sy0) = Self::snap_walkable(grid, sx, sy, 8)?;
        let (gx0, gy0) = Self::snap_walkable(grid, gx, gy, 8)?;
        if sx0 == gx0 && sy0 == gy0 {
            return Some(vec![start_xz, goal_xz]);
        }
        if Self::line_walkable(grid, sx0, sy0, gx0, gy0) {
            return Some(vec![start_xz, goal_xz]);
        }

        let start_idx = sy0 * w + sx0;
        let goal_idx = gy0 * w + gx0;
        let mut g_score: HashMap<usize, f64> = HashMap::new();
        let mut came_from: HashMap<usize, usize> = HashMap::new();
        let mut visited: HashSet<usize> = HashSet::new();
        let mut heap: BinaryHeap<HeapItem> = BinaryHeap::new();

        g_score.insert(start_idx, 0.0);
        heap.push(HeapItem {
            f: (gx0 as f64 - sx0 as f64).hypot(gy0 as f64 - sy0 as f64),
            idx: start_idx,
        });

        const NEIGHBORS: [(isize, isize, f64); 8] = [
            (1, 0, 1.0),
            (-1, 0, 1.0),
            (0, 1, 1.0),
            (0, -1, 1.0),
            (1, 1, std::f64::consts::SQRT_2),
            (1, -1, std::f64::consts::SQRT_2),
            (-1, 1, std::f64::consts::SQRT_2),
            (-1, -1, std::f64::consts::SQRT_2),
        ];

        let mut expansions = 0usize;
        let mut found = false;
        while let Some(HeapItem { idx: cur, .. }) = heap.pop() {
            if expansions >= max_expansions {
                break;
            }
            if !visited.insert(cur) {
                continue;
            }
            if cur == goal_idx {
                found = true;
                break;
            }
            expansions += 1;
            let cx = (cur % w) as isize;
            let cy = (cur / w) as isize;
            let base_g = *g_score.get(&cur).unwrap_or(&1e18);

            for (dx, dy, step_cost) in NEIGHBORS {
                let nx = cx + dx;
                let ny = cy + dy;
                if nx < 0 || nx >= w as isize || ny < 0 || ny >= h as isize {
                    continue;
                }
                let nidx = (ny as usize) * w + (nx as usize);
                if !grid.walk[nidx] || visited.contains(&nidx) {
                    continue;
                }
                let clr = grid.dt[nidx] as f64;
                let wall_pen = if clr <= 1.2 {
                    0.25
                } else if clr <= 2.2 {
                    0.08
                } else {
                    0.0
                };
                let ng = base_g + step_cost + wall_pen;
                if ng < *g_score.get(&nidx).unwrap_or(&1e18) {
                    g_score.insert(nidx, ng);
                    came_from.insert(nidx, cur);
                    let h_val = (gx0 as f64 - nx as f64).hypot(gy0 as f64 - ny as f64);
                    heap.push(HeapItem {
                        f: ng + h_val,
                        idx: nidx,
                    });
                }
            }
        }
        if !found {
            return None;
        }

        let mut cells = Vec::new();
        let mut cur = goal_idx;
        while cur != start_idx {
            cells.push((cur % w, cur / w));
            cur = *came_from.get(&cur)?;
        }
        cells.push((sx0, sy0));
        cells.reverse();

        // String-pulling
        let mut pulled = vec![cells[0]];
        let mut anchor = 0usize;
        while anchor < cells.len() - 1 {
            let mut far = cells.len() - 1;
            while far > anchor + 1 {
                if Self::line_walkable(
                    grid,
                    cells[anchor].0,
                    cells[anchor].1,
                    cells[far].0,
                    cells[far].1,
                ) {
                    break;
                }
                far -= 1;
            }
            pulled.push(cells[far]);
            anchor = far;
        }

        let mut world_pts = Vec::with_capacity(pulled.len());
        world_pts.push(start_xz);
        for &(cx, cy) in &pulled[1..pulled.len().saturating_sub(1)] {
            let wx = sl.x0 + cx as f64 / grid.eff_ppu;
            let wz = sl.z0 + cy as f64 / grid.eff_ppu;
            world_pts.push((wx, wz));
        }
        world_pts.push(goal_xz);
        let _ = self.ds;
        Some(world_pts)
    }
}

fn point_to_segment_dist(px: f64, pz: f64, ax: f64, az: f64, bx: f64, bz: f64) -> f64 {
    let dx = bx - ax;
    let dz = bz - az;
    let len2 = dx * dx + dz * dz;
    if len2 < 1e-12 {
        return (px - ax).hypot(pz - az);
    }
    let t = (((px - ax) * dx + (pz - az) * dz) / len2).clamp(0.0, 1.0);
    (px - (ax + t * dx)).hypot(pz - (az + t * dz))
}

fn rdp_indices(pts: &[(f64, f64)], eps: f64) -> Vec<usize> {
    let n = pts.len();
    if n <= 2 {
        return (0..n).collect();
    }
    let mut keep = vec![false; n];
    keep[0] = true;
    keep[n - 1] = true;
    let mut stack = vec![(0usize, n - 1)];
    while let Some((i0, i1)) = stack.pop() {
        let (ax, az) = pts[i0];
        let (bx, bz) = pts[i1];
        let mut max_d = -1.0f64;
        let mut max_idx = 0usize;
        for (k, pt) in pts.iter().enumerate().take(i1).skip(i0 + 1) {
            let d = point_to_segment_dist(pt.0, pt.1, ax, az, bx, bz);
            if d > max_d {
                max_d = d;
                max_idx = k;
            }
        }
        if max_d > eps && max_idx > i0 {
            keep[max_idx] = true;
            stack.push((i0, max_idx));
            stack.push((max_idx, i1));
        }
    }
    keep.into_iter()
        .enumerate()
        .filter_map(|(i, f)| f.then_some(i))
        .collect()
}

fn extract_raw_points(events: &[PlayerPoseEvent]) -> Vec<RawPoint> {
    let mut out = Vec::new();
    for ev in events {
        if ev.status != "tracking" {
            continue;
        }
        let Some(ref p) = ev.pose else {
            continue;
        };
        out.push(RawPoint {
            seq: ev.seq,
            t_ms: ev.t_capture_ms as i64,
            floor: p.floor,
            sublayer_id: p.sublayer_id.clone(),
            surface_id: p.surface_id.clone(),
            x: p.x,
            y: p.y,
            z: p.z,
        });
    }
    out
}

fn compute_settled_split_index(pts: &[RawPoint], settle_sec: f64, settle_dist: f64) -> usize {
    let n = pts.len();
    if n < 3 {
        return 0;
    }
    let head = &pts[n - 1];
    let t_cut_ms = head.t_ms - (settle_sec * 1000.0).round() as i64;

    let mut idx_time = n - 1;
    let mut max_move = 0.0f64;
    while idx_time > 0 && pts[idx_time - 1].t_ms >= t_cut_ms {
        idx_time -= 1;
        let p = &pts[idx_time];
        if p.sublayer_id != head.sublayer_id {
            max_move = 999.0;
        } else {
            let d = (p.x - head.x).hypot(p.z - head.z);
            if d > max_move {
                max_move = d;
            }
        }
    }
    if max_move >= settle_dist {
        return idx_time;
    }

    let mut idx_dist = idx_time;
    while idx_dist > 0 {
        let prev = &pts[idx_dist - 1];
        if prev.sublayer_id != head.sublayer_id {
            break;
        }
        if (prev.x - head.x).hypot(prev.z - head.z) > settle_dist {
            break;
        }
        idx_dist -= 1;
    }
    idx_dist
}

fn suppress_glitches(pts: &[RawPoint]) -> Vec<RawPoint> {
    if pts.len() < 4 {
        return pts.to_vec();
    }
    let mut runs: Vec<Vec<RawPoint>> = Vec::new();
    for p in pts {
        if runs
            .last()
            .is_some_and(|r| r[0].sublayer_id == p.sublayer_id)
        {
            runs.last_mut().unwrap().push(p.clone());
        } else {
            runs.push(vec![p.clone()]);
        }
    }
    let mut cleaned_runs: Vec<RawPoint> = Vec::new();
    for i in 0..runs.len() {
        let r = &runs[i];
        let dur = (r.last().unwrap().t_ms - r[0].t_ms) as f64 / 1000.0;
        if i > 0
            && i + 1 < runs.len()
            && r.len() <= 3
            && dur < 1.2
            && runs[i - 1][0].sublayer_id == runs[i + 1][0].sublayer_id
        {
            continue;
        }
        cleaned_runs.extend(r.iter().cloned());
    }

    let mut out = Vec::with_capacity(cleaned_runs.len());
    let m = cleaned_runs.len();
    for i in 0..m {
        let p = &cleaned_runs[i];
        if i > 0 && i + 1 < m {
            let a = &cleaned_runs[i - 1];
            let b = &cleaned_runs[i + 1];
            if a.sublayer_id == p.sublayer_id && p.sublayer_id == b.sublayer_id {
                let d_ap = (p.x - a.x).hypot(p.z - a.z);
                let d_pb = (b.x - p.x).hypot(b.z - p.z);
                let d_ab = (b.x - a.x).hypot(b.z - a.z);
                if d_ap > 14.0 && d_pb > 14.0 && d_ab < 12.0 {
                    continue;
                }
            }
        }
        out.push(p.clone());
    }
    out
}

fn classify_stop_from_map(
    floor: i32,
    sublayer_id: &str,
    x: f64,
    z: f64,
    loot_items: &[LootItemJson],
    tactical_features: &[TacticalFeatureJson],
    pulled_switches: &mut HashSet<String>,
) -> (String, String, String) {
    let mut near_loots: Vec<(f64, &LootItemJson)> = loot_items
        .iter()
        .filter(|l| l.floor == floor && l.sublayer_id == sublayer_id)
        .filter_map(|l| {
            let d = (x - l.position.x).hypot(z - l.position.z);
            (d <= 16.5).then_some((d, l))
        })
        .collect();
    near_loots.sort_by(|a, b| a.0.total_cmp(&b.0));

    let mut near_tact: Vec<(f64, &TacticalFeatureJson)> = tactical_features
        .iter()
        .filter(|t| t.floor == floor && t.sublayer_id == sublayer_id)
        .filter_map(|t| {
            let d = (x - t.position.x).hypot(z - t.position.z);
            (d <= 16.0).then_some((d, t))
        })
        .collect();
    near_tact.sort_by(|a, b| a.0.total_cmp(&b.0));

    let room_name = near_loots
        .first()
        .and_then(|(_, l)| l.room_name.as_deref())
        .unwrap_or("")
        .trim();

    for &(d, t) in &near_tact {
        if t.category == "power_switch" && d <= 10.0 && !pulled_switches.contains(&t.id) {
            pulled_switches.insert(t.id.clone());
            return ("interact".to_string(), "拉闸".to_string(), String::new());
        }
    }
    for &(d, t) in &near_tact {
        if t.category == "keycard" && d <= 9.5 {
            return ("interact".to_string(), "房卡".to_string(), String::new());
        }
    }
    for &(d, t) in &near_tact {
        if t.category == "red_room" && d <= 10.5 {
            return ("loot".to_string(), "红房".to_string(), String::new());
        }
    }
    if !near_loots.is_empty() {
        let label = if room_name.is_empty() {
            "开箱".to_string()
        } else {
            format!("开箱 · {room_name}")
        };
        return ("loot".to_string(), label, String::new());
    }
    ("stay".to_string(), "停留".to_string(), String::new())
}

#[allow(clippy::too_many_arguments)]
fn detect_and_merge_stays(
    seg_pts: &[RawPoint],
    index: &MapWorldIndex,
    stop_counter: &mut usize,
    pulled_switches: &mut HashSet<String>,
) -> (Vec<RawPoint>, Vec<StopMarker>) {
    let n = seg_pts.len();
    if n < 2 {
        return (seg_pts.to_vec(), Vec::new());
    }

    let cluster_radius = 11.5;
    let min_stay_sec = 10.0;
    let min_combat_sec = 8.0;
    let min_combat_path = 24.0;

    let sub = &seg_pts[0].sublayer_id;
    let floor = seg_pts[0].floor;

    let mut switch_anchors: HashMap<usize, &TacticalFeatureJson> = HashMap::new();
    for sw in &index.tactical_features {
        if sw.category != "power_switch"
            || sw.floor != floor
            || sw.sublayer_id != *sub
            || pulled_switches.contains(&sw.id)
        {
            continue;
        }
        let mut best_i: Option<usize> = None;
        let mut best_d = 6.5;
        for (idx_p, pt) in seg_pts.iter().enumerate() {
            let d = (pt.x - sw.position.x).hypot(pt.z - sw.position.z);
            if d < best_d {
                best_d = d;
                best_i = Some(idx_p);
            }
        }
        if let Some(bi) = best_i {
            switch_anchors.insert(bi, sw);
        }
    }

    let mut merged: Vec<RawPoint> = Vec::new();
    let mut stops: Vec<StopMarker> = Vec::new();
    let mut i = 0usize;

    while i < n {
        if let Some(sw) = switch_anchors.get(&i) {
            if !pulled_switches.contains(&sw.id) {
                pulled_switches.insert(sw.id.clone());
                let pt = &seg_pts[i];
                *stop_counter += 1;
                stops.push(StopMarker {
                    id: format!("stop-{:02}", *stop_counter),
                    kind: "interact".to_string(),
                    label: "拉闸".to_string(),
                    detail: String::new(),
                    floor,
                    sublayer_id: sub.clone(),
                    surface_id: pt.surface_id.clone(),
                    x: round_to(pt.x, 3),
                    y: round_to(pt.y, 3),
                    z: round_to(pt.z, 3),
                    start_ms: pt.t_ms,
                    end_ms: pt.t_ms + 1500,
                    duration_sec: 2.0,
                    path_length: 0.0,
                    radius: round_to((pt.x - sw.position.x).hypot(pt.z - sw.position.z), 1),
                });
                merged.push(pt.clone());
                i += 1;
                continue;
            }
        }

        let mut cx = seg_pts[i].x;
        let mut cz = seg_pts[i].z;
        let mut j = i + 1;
        let mut sum_x = cx;
        let mut sum_z = cz;
        let mut path_len = 0.0f64;

        while j < n {
            if seg_pts[j].t_ms - seg_pts[j - 1].t_ms > 18_000 {
                break;
            }
            let nx = seg_pts[j].x;
            let nz = seg_pts[j].z;
            let cnt = (j - i + 1) as f64;
            let cand_cx = (sum_x + nx) / cnt;
            let cand_cz = (sum_z + nz) / cnt;
            if (nx - cand_cx).hypot(nz - cand_cz) > cluster_radius {
                break;
            }
            if (seg_pts[i].x - cand_cx).hypot(seg_pts[i].z - cand_cz) > cluster_radius * 1.25 {
                break;
            }
            path_len += (nx - seg_pts[j - 1].x).hypot(nz - seg_pts[j - 1].z);
            sum_x += nx;
            sum_z += nz;
            cx = cand_cx;
            cz = cand_cz;
            j += 1;
        }

        let cluster = &seg_pts[i..j];
        let dur_sec = (cluster.last().unwrap().t_ms - cluster[0].t_ms) as f64 / 1000.0;
        let net_disp = (cluster.last().unwrap().x - cluster[0].x)
            .hypot(cluster.last().unwrap().z - cluster[0].z);
        let max_r = cluster
            .iter()
            .map(|p| (p.x - cx).hypot(p.z - cz))
            .fold(0.0f64, f64::max);

        let cluster_sw_idx = (i..j).find(|k| {
            switch_anchors
                .get(k)
                .is_some_and(|sw| !pulled_switches.contains(&sw.id))
        });

        let is_pacing = cluster.len() >= 6
            && dur_sec >= min_combat_sec
            && path_len >= min_combat_path
            && path_len >= (net_disp * 2.4).max(24.0);
        let is_stay =
            cluster.len() >= 6 && dur_sec >= min_stay_sec && max_r <= cluster_radius * 1.25;

        if is_pacing || is_stay {
            let (ax, ay, az, asurf, kind, label, detail) = if let Some(sw_i) = cluster_sw_idx {
                let sw = switch_anchors[&sw_i];
                pulled_switches.insert(sw.id.clone());
                let sw_pt = &seg_pts[sw_i];
                (
                    sw_pt.x,
                    sw_pt.y,
                    sw_pt.z,
                    sw_pt.surface_id.clone(),
                    "interact".to_string(),
                    "拉闸".to_string(),
                    String::new(),
                )
            } else {
                let medoid = cluster
                    .iter()
                    .min_by(|a, b| {
                        (a.x - cx)
                            .hypot(a.z - cz)
                            .total_cmp(&(b.x - cx).hypot(b.z - cz))
                    })
                    .unwrap();
                let hit = index.resolve_surface(
                    medoid.floor,
                    &medoid.sublayer_id,
                    cx,
                    cz,
                    Some(medoid.y),
                    2.0,
                );
                let (ax, ay, az, asurf) = match hit {
                    Some(h) => (cx, h.y, cz, h.surface_id),
                    None => (medoid.x, medoid.y, medoid.z, medoid.surface_id.clone()),
                };
                let (k, l, d) = classify_stop_from_map(
                    medoid.floor,
                    &medoid.sublayer_id,
                    ax,
                    az,
                    &index.loot_items,
                    &index.tactical_features,
                    pulled_switches,
                );
                (ax, ay, az, asurf, k, l, d)
            };

            let can_merge_prev = cluster_sw_idx.is_none()
                && stops.last().is_some_and(|prev_st| {
                    prev_st.sublayer_id == *sub
                        && prev_st.kind != "interact"
                        && (cluster[0].t_ms - prev_st.end_ms) <= 12_000
                        && (ax - prev_st.x).hypot(az - prev_st.z) <= 16.0
                });

            if can_merge_prev {
                let prev_st = stops.last_mut().unwrap();
                let new_dur = (cluster.last().unwrap().t_ms - prev_st.start_ms) as f64 / 1000.0;
                let mx = 0.5 * (prev_st.x + ax);
                let mz = 0.5 * (prev_st.z + az);
                let (mkind, mlabel, mdetail) = classify_stop_from_map(
                    floor,
                    sub,
                    mx,
                    mz,
                    &index.loot_items,
                    &index.tactical_features,
                    pulled_switches,
                );
                prev_st.end_ms = cluster.last().unwrap().t_ms;
                prev_st.duration_sec = round_to(new_dur, 1);
                prev_st.path_length = round_to(prev_st.path_length + path_len, 1);
                prev_st.x = round_to(mx, 3);
                prev_st.z = round_to(mz, 3);
                prev_st.kind = mkind;
                prev_st.label = mlabel;
                prev_st.detail = mdetail;
            } else {
                *stop_counter += 1;
                stops.push(StopMarker {
                    id: format!("stop-{:02}", *stop_counter),
                    kind,
                    label,
                    detail,
                    floor,
                    sublayer_id: sub.clone(),
                    surface_id: asurf.clone(),
                    x: round_to(ax, 3),
                    y: round_to(ay, 3),
                    z: round_to(az, 3),
                    start_ms: cluster[0].t_ms,
                    end_ms: cluster.last().unwrap().t_ms,
                    duration_sec: round_to(dur_sec, 1),
                    path_length: round_to(path_len, 1),
                    radius: round_to(max_r, 1),
                });
            }

            if merged
                .last()
                .is_none_or(|m| (cluster[0].x - m.x).hypot(cluster[0].z - m.z) > 2.5)
            {
                merged.push(cluster[0].clone());
            }
            merged.push(RawPoint {
                seq: cluster[cluster.len() / 2].seq,
                t_ms: (cluster[0].t_ms + cluster.last().unwrap().t_ms) / 2,
                floor,
                sublayer_id: sub.clone(),
                surface_id: asurf,
                x: ax,
                y: ay,
                z: az,
            });
            let last_c = cluster.last().unwrap();
            if (last_c.x - ax).hypot(last_c.z - az) > 3.5 {
                merged.push(last_c.clone());
            }
            i = j;
        } else {
            merged.push(seg_pts[i].clone());
            i += 1;
        }
    }

    (merged, stops)
}

fn find_connecting_link(
    index: &MapWorldIndex,
    a: &RawPoint,
    b: &RawPoint,
    max_dist: f64,
) -> Option<RouteTransition> {
    let mut best: Option<(f64, RouteTransition)> = None;
    for lk in &index.verified_links {
        let pairs = [
            (&lk.from, &lk.to, false),
            (&lk.to, &lk.from, lk.direction == "one_way"),
        ];
        for (ef, et, skip) in pairs {
            if skip || ef.sublayer_id != a.sublayer_id || et.sublayer_id != b.sublayer_id {
                continue;
            }
            let af = ef.walkable_anchor.as_ref().unwrap_or(&ef.position);
            let at = et.walkable_anchor.as_ref().unwrap_or(&et.position);
            let df = (a.x - af.x).hypot(a.z - af.z);
            let dt = (b.x - at.x).hypot(b.z - at.z);
            let score = df + dt;
            if df <= max_dist && dt <= max_dist && best.as_ref().is_none_or(|(bs, _)| score < *bs) {
                best = Some((
                    score,
                    RouteTransition {
                        link_id: lk.id.clone(),
                        name: if lk.name.is_empty() {
                            lk.id.clone()
                        } else {
                            lk.name.clone()
                        },
                        kind: if lk.kind.is_empty() {
                            "elevator".to_string()
                        } else {
                            lk.kind.clone()
                        },
                        from_floor: ef.floor,
                        from_sublayer_id: ef.sublayer_id.clone(),
                        from_pos: RoutePos3 {
                            x: round_to(af.x, 3),
                            y: round_to(af.y, 3),
                            z: round_to(af.z, 3),
                        },
                        to_floor: et.floor,
                        to_sublayer_id: et.sublayer_id.clone(),
                        to_pos: RoutePos3 {
                            x: round_to(at.x, 3),
                            y: round_to(at.y, 3),
                            z: round_to(at.z, 3),
                        },
                        t_ms: (a.t_ms + b.t_ms) / 2,
                        chunk_idx: None,
                    },
                ));
            }
        }
    }
    best.map(|(_, tr)| tr)
}

fn smooth_and_resolve_polyline(
    pts: &[RawPoint],
    router: &WalkableGridRouter,
    index: &MapWorldIndex,
    rdp_eps: f64,
) -> Vec<RouteVertex> {
    if pts.is_empty() {
        return Vec::new();
    }
    let sub = &pts[0].sublayer_id;
    let floor = pts[0].floor;

    // Step 1: Densify gaps (>3.2u) via walkable A*
    let mut expanded: Vec<(f64, f64, i64, f64, String)> = vec![(
        pts[0].x,
        pts[0].z,
        pts[0].t_ms,
        pts[0].y,
        pts[0].surface_id.clone(),
    )];
    for i in 1..pts.len() {
        let prev = &pts[i - 1];
        let cur = &pts[i];
        let d = (cur.x - prev.x).hypot(cur.z - prev.z);
        if d < 0.25 {
            continue;
        }
        if d > 3.2 && d <= 120.0 {
            if let Some(path) = router.find_path(index, sub, (prev.x, prev.z), (cur.x, cur.z), 12000)
            {
                if path.len() >= 2 {
                    let n_legs = (path.len() - 1) as f64;
                    for (k, &(wx, wz)) in path.iter().enumerate().skip(1) {
                        let frac = k as f64 / n_legs;
                        let tm = (prev.t_ms as f64 + (cur.t_ms - prev.t_ms) as f64 * frac).round()
                            as i64;
                        expanded.push((wx, wz, tm, cur.y, cur.surface_id.clone()));
                    }
                    continue;
                }
            }
        }
        expanded.push((cur.x, cur.z, cur.t_ms, cur.y, cur.surface_id.clone()));
    }

    if expanded.len() == 1 {
        let (x, z, tm, y, ref surf) = expanded[0];
        return vec![RouteVertex {
            floor,
            sublayer_id: sub.clone(),
            surface_id: surf.clone(),
            x: round_to(x, 3),
            y: round_to(y, 3),
            z: round_to(z, 3),
            t_ms: tm,
        }];
    }

    // Step 2: RDP simplification
    let xz_list: Vec<(f64, f64)> = expanded.iter().map(|p| (p.0, p.1)).collect();
    let keep_idx = rdp_indices(&xz_list, rdp_eps);
    let mut simp: Vec<(f64, f64, i64, f64, String)> =
        keep_idx.into_iter().map(|k| expanded[k].clone()).collect();

    // Step 3: Gentle Chaikin softening (preserving sharp dead-end U-turns)
    if simp.len() >= 3 {
        let mut smoothed = Vec::with_capacity(simp.len());
        smoothed.push(simp[0].clone());
        for k in 1..(simp.len() - 1) {
            let (ax, az) = (simp[k - 1].0, simp[k - 1].1);
            let (bx, bz) = (simp[k].0, simp[k].1);
            let (cx, cz) = (simp[k + 1].0, simp[k + 1].1);
            let (v1x, v1z) = (bx - ax, bz - az);
            let (v2x, v2z) = (cx - bx, cz - bz);
            let l1 = v1x.hypot(v1z);
            let l2 = v2x.hypot(v2z);
            let is_uturn = l1 > 1e-4 && l2 > 1e-4 && ((v1x * v2x + v1z * v2z) / (l1 * l2)) < -0.25;
            if is_uturn {
                smoothed.push(simp[k].clone());
                continue;
            }
            let mx = 0.2 * ax + 0.6 * bx + 0.2 * cx;
            let mz = 0.2 * az + 0.6 * bz + 0.2 * cz;
            let last_s = smoothed.last().unwrap();
            if router.is_segment_walkable(index, sub, (last_s.0, last_s.1), (mx, mz))
                && router.is_segment_walkable(index, sub, (mx, mz), (cx, cz))
            {
                smoothed.push((mx, mz, simp[k].2, simp[k].3, simp[k].4.clone()));
            } else {
                smoothed.push(simp[k].clone());
            }
        }
        smoothed.push(simp.last().unwrap().clone());
        simp = smoothed;
    }

    // Step 4: Subdivide long legs (>10u) for smooth slope elevation
    let mut final_pts: Vec<RouteVertex> = Vec::new();
    let mut prev_y: Option<f64> = Some(simp[0].3);
    for k in 0..simp.len() {
        let (x, z, tm, fallback_y, ref fallback_surf) = simp[k];
        if k > 0 {
            let (px, pz, ptm) = (simp[k - 1].0, simp[k - 1].1, simp[k - 1].2);
            let seg_d = (x - px).hypot(z - pz);
            if seg_d > 10.0 {
                let n_sub = (seg_d / 7.5).ceil() as usize;
                for s in 1..n_sub {
                    let f = s as f64 / n_sub as f64;
                    let ix = px + (x - px) * f;
                    let iz = pz + (z - pz) * f;
                    let it = (ptm as f64 + (tm - ptm) as f64 * f).round() as i64;
                    let hit = index.resolve_surface(floor, sub, ix, iz, prev_y, 2.0);
                    let iy = hit
                        .as_ref()
                        .map(|h| h.y)
                        .unwrap_or_else(|| prev_y.unwrap_or(fallback_y));
                    let isurf = hit
                        .map(|h| h.surface_id)
                        .unwrap_or_else(|| fallback_surf.clone());
                    prev_y = Some(iy);
                    final_pts.push(RouteVertex {
                        floor,
                        sublayer_id: sub.clone(),
                        surface_id: isurf,
                        x: round_to(ix, 3),
                        y: round_to(iy, 3),
                        z: round_to(iz, 3),
                        t_ms: it,
                    });
                }
            }
        }
        let hit = index.resolve_surface(floor, sub, x, z, prev_y, 2.5);
        let ry = hit.as_ref().map(|h| h.y).unwrap_or(fallback_y);
        let rsurf = hit
            .map(|h| h.surface_id)
            .unwrap_or_else(|| fallback_surf.clone());
        prev_y = Some(ry);
        final_pts.push(RouteVertex {
            floor,
            sublayer_id: sub.clone(),
            surface_id: rsurf,
            x: round_to(x, 3),
            y: round_to(ry, 3),
            z: round_to(z, 3),
            t_ms: tm,
        });
    }
    final_pts
}

fn raw_points_to_live_segments(pts: &[RawPoint]) -> Vec<Vec<RouteVertex>> {
    if pts.is_empty() {
        return Vec::new();
    }
    let mut segs: Vec<Vec<RouteVertex>> = Vec::new();
    let mut cur: Vec<RouteVertex> = Vec::new();
    let mut prev: Option<&RawPoint> = None;
    for p in pts {
        let d = prev
            .filter(|pr| pr.sublayer_id == p.sublayer_id)
            .map(|pr| (p.x - pr.x).hypot(p.z - pr.z))
            .unwrap_or(0.0);
        if prev.is_some_and(|pr| pr.sublayer_id != p.sublayer_id || d > 18.0) && !cur.is_empty() {
            segs.push(std::mem::take(&mut cur));
        }
        if cur
            .last()
            .is_none_or(|c| (p.x - c.x).hypot(p.z - c.z) >= 0.18)
        {
            cur.push(RouteVertex {
                floor: p.floor,
                sublayer_id: p.sublayer_id.clone(),
                surface_id: p.surface_id.clone(),
                x: round_to(p.x, 3),
                y: round_to(p.y, 3),
                z: round_to(p.z, 3),
                t_ms: p.t_ms,
            });
        }
        prev = Some(p);
    }
    if !cur.is_empty() {
        segs.push(cur);
    }
    segs
}

pub struct RouteOptimizer {
    router: WalkableGridRouter,
}

impl RouteOptimizer {
    pub fn new(index: &MapWorldIndex) -> Self {
        Self {
            router: WalkableGridRouter::new(index, 2),
        }
    }

    pub fn optimize_events(
        &self,
        index: &MapWorldIndex,
        events: &[PlayerPoseEvent],
        mode: &str,
        settle_sec: f64,
        settle_dist: f64,
    ) -> PolishedTrail {
        let raw_pts = extract_raw_points(events);
        if raw_pts.is_empty() {
            return PolishedTrail {
                mode: mode.to_string(),
                session_id: None,
                settled_segments: Vec::new(),
                live_segments: Vec::new(),
                stops: Vec::new(),
                transitions: Vec::new(),
                stats: RouteStats {
                    raw_points: 0,
                    settled_points: 0,
                    duration_sec: 0.0,
                    floors: Vec::new(),
                    stop_count: 0,
                    transition_count: 0,
                },
            };
        }

        let (settled_raw, live_raw): (&[RawPoint], &[RawPoint]) = if mode == "rolling" {
            let split_idx = compute_settled_split_index(&raw_pts, settle_sec, settle_dist);
            let live_start = if split_idx > 0 { split_idx - 1 } else { 0 };
            (&raw_pts[..split_idx], &raw_pts[live_start..])
        } else {
            (&raw_pts[..], &[])
        };

        let cleaned = suppress_glitches(settled_raw);
        let mut sub_chunks: Vec<Vec<RawPoint>> = Vec::new();
        for p in cleaned {
            if sub_chunks
                .last()
                .is_some_and(|c| c[0].sublayer_id == p.sublayer_id)
            {
                sub_chunks.last_mut().unwrap().push(p);
            } else {
                sub_chunks.push(vec![p]);
            }
        }

        let mut settled_segments: Vec<Vec<RouteVertex>> = Vec::new();
        let mut all_stops: Vec<StopMarker> = Vec::new();
        let mut transitions: Vec<RouteTransition> = Vec::new();
        let mut stop_counter = 0usize;
        let mut pulled_switches: HashSet<String> = HashSet::new();

        for idx_c in 0..sub_chunks.len() {
            let chunk = &sub_chunks[idx_c];
            let mut next_link: Option<RouteTransition> = None;
            if idx_c + 1 < sub_chunks.len() {
                let nxt_first = &sub_chunks[idx_c + 1][0];
                let chunk_last = chunk.last().unwrap();
                next_link = find_connecting_link(index, chunk_last, nxt_first, 48.0);
                if next_link.is_none() {
                    let d_bound = (nxt_first.x - chunk_last.x).hypot(nxt_first.z - chunk_last.z);
                    if d_bound > 18.0 || nxt_first.floor != chunk_last.floor {
                        let pname = if nxt_first.sublayer_id == "2f-vip" {
                            "进入顶层专用梯厅"
                        } else {
                            "区域通道切换"
                        };
                        next_link = Some(RouteTransition {
                            link_id: format!(
                                "portal-{}-to-{}",
                                chunk_last.sublayer_id, nxt_first.sublayer_id
                            ),
                            name: pname.to_string(),
                            kind: "portal".to_string(),
                            from_floor: chunk_last.floor,
                            from_sublayer_id: chunk_last.sublayer_id.clone(),
                            from_pos: RoutePos3 {
                                x: round_to(chunk_last.x, 3),
                                y: round_to(chunk_last.y, 3),
                                z: round_to(chunk_last.z, 3),
                            },
                            to_floor: nxt_first.floor,
                            to_sublayer_id: nxt_first.sublayer_id.clone(),
                            to_pos: RoutePos3 {
                                x: round_to(nxt_first.x, 3),
                                y: round_to(nxt_first.y, 3),
                                z: round_to(nxt_first.z, 3),
                            },
                            t_ms: (chunk_last.t_ms + nxt_first.t_ms) / 2,
                            chunk_idx: None,
                        });
                    }
                }
            }

            let prev_link = transitions
                .last()
                .filter(|tr| idx_c > 0 && tr.chunk_idx == Some(idx_c - 1))
                .cloned();

            let (mut merged_chunk, stops) =
                detect_and_merge_stays(chunk, index, &mut stop_counter, &mut pulled_switches);
            all_stops.extend(stops);

            if let Some(ref pl) = prev_link {
                if pl.kind != "portal" && !merged_chunk.is_empty() {
                    let tp = &pl.to_pos;
                    let d_in = (merged_chunk[0].x - tp.x).hypot(merged_chunk[0].z - tp.z);
                    if d_in > 0.6 && d_in <= 48.0 {
                        let first = merged_chunk[0].clone();
                        merged_chunk.insert(
                            0,
                            RawPoint {
                                seq: first.seq,
                                t_ms: (first.t_ms - 400).max(0),
                                floor: pl.to_floor,
                                sublayer_id: pl.to_sublayer_id.clone(),
                                surface_id: first.surface_id,
                                x: tp.x,
                                y: tp.y,
                                z: tp.z,
                            },
                        );
                    }
                }
            }

            if let Some(mut nl) = next_link {
                if nl.kind != "portal" && !merged_chunk.is_empty() {
                    let fp = &nl.from_pos;
                    let last = merged_chunk.last().unwrap().clone();
                    let d_out = (last.x - fp.x).hypot(last.z - fp.z);
                    if d_out > 0.6 && d_out <= 48.0 {
                        merged_chunk.push(RawPoint {
                            seq: last.seq,
                            t_ms: last.t_ms + 400,
                            floor: nl.from_floor,
                            sublayer_id: nl.from_sublayer_id.clone(),
                            surface_id: last.surface_id,
                            x: fp.x,
                            y: fp.y,
                            z: fp.z,
                        });
                    }
                }
                nl.chunk_idx = Some(idx_c);
                transitions.push(nl);
            } else if idx_c + 1 < sub_chunks.len() && !merged_chunk.is_empty() {
                let nxt_first = &sub_chunks[idx_c + 1][0];
                let last = merged_chunk.last().unwrap().clone();
                if nxt_first.floor == last.floor
                    && (nxt_first.x - last.x).hypot(nxt_first.z - last.z) <= 16.0
                {
                    merged_chunk.push(RawPoint {
                        seq: last.seq,
                        t_ms: (last.t_ms + nxt_first.t_ms) / 2,
                        floor: last.floor,
                        sublayer_id: last.sublayer_id,
                        surface_id: last.surface_id,
                        x: nxt_first.x,
                        y: nxt_first.y,
                        z: nxt_first.z,
                    });
                }
            }

            let poly = smooth_and_resolve_polyline(&merged_chunk, &self.router, index, 0.9);
            if !poly.is_empty() {
                settled_segments.push(poly);
            }
        }

        let live_segments = raw_points_to_live_segments(live_raw);
        let mut floors: Vec<i32> = raw_pts.iter().map(|p| p.floor).collect();
        floors.sort_unstable();
        floors.dedup();
        let dur_sec = ((raw_pts.last().unwrap().t_ms - raw_pts[0].t_ms) as f64 / 1000.0).max(0.0);
        let settled_pt_count: usize = settled_segments.iter().map(|s| s.len()).sum();

        PolishedTrail {
            mode: mode.to_string(),
            session_id: None,
            settled_segments,
            live_segments,
            stats: RouteStats {
                raw_points: raw_pts.len(),
                settled_points: settled_pt_count,
                duration_sec: round_to(dur_sec, 1),
                floors,
                stop_count: all_stops.len(),
                transition_count: transitions.len(),
            },
            stops: all_stops,
            transitions,
        }
    }

    pub fn build_saved_route_doc(
        &self,
        index: &MapWorldIndex,
        events: &[PlayerPoseEvent],
        title: &str,
        description: &str,
        route_id: Option<&str>,
        source_label: &str,
    ) -> SavedRouteDoc {
        let opt = self.optimize_events(index, events, "final", 5.0, 14.0);
        let now: DateTime<Utc> = Utc::now();
        let now_ts = now.timestamp();
        let rid = route_id
            .map(|s| s.to_string())
            .unwrap_or_else(|| format!("route-{now_ts}"));

        let start_pt = opt.settled_segments.first().and_then(|s| s.first());
        let end_pt = opt.settled_segments.last().and_then(|s| s.last());

        let mut timeline: Vec<TimelineEntry> = Vec::new();
        if let Some(sp) = start_pt {
            timeline.push(TimelineEntry {
                kind: "start".to_string(),
                id: None,
                link_id: None,
                label: format!("起点 · {}", sublayer_name_zh(&sp.sublayer_id)),
                floor: sp.floor,
                sublayer_id: sp.sublayer_id.clone(),
                to_floor: None,
                to_sublayer_id: None,
                x: sp.x,
                y: sp.y,
                z: sp.z,
                t_ms: sp.t_ms,
                duration_sec: None,
            });
        }

        let mut mid: Vec<TimelineEntry> = Vec::new();
        for st in &opt.stops {
            mid.push(TimelineEntry {
                kind: st.kind.clone(),
                id: Some(st.id.clone()),
                link_id: None,
                label: st.label.clone(),
                floor: st.floor,
                sublayer_id: st.sublayer_id.clone(),
                to_floor: None,
                to_sublayer_id: None,
                x: st.x,
                y: st.y,
                z: st.z,
                t_ms: st.start_ms,
                duration_sec: Some(st.duration_sec),
            });
        }
        for tr in &opt.transitions {
            let label = if tr.from_floor != tr.to_floor {
                format!("{} ({}F→{}F)", tr.name, tr.from_floor, tr.to_floor)
            } else {
                format!("{} ({})", tr.name, sublayer_name_zh(&tr.to_sublayer_id))
            };
            mid.push(TimelineEntry {
                kind: "transition".to_string(),
                id: None,
                link_id: Some(tr.link_id.clone()),
                label,
                floor: tr.from_floor,
                sublayer_id: tr.from_sublayer_id.clone(),
                to_floor: Some(tr.to_floor),
                to_sublayer_id: Some(tr.to_sublayer_id.clone()),
                x: tr.from_pos.x,
                y: tr.from_pos.y,
                z: tr.from_pos.z,
                t_ms: tr.t_ms,
                duration_sec: None,
            });
        }
        mid.sort_by_key(|item| item.t_ms);
        timeline.extend(mid);

        if let Some(ep) = end_pt {
            timeline.push(TimelineEntry {
                kind: "end".to_string(),
                id: None,
                link_id: None,
                label: format!("终点 · {}", sublayer_name_zh(&ep.sublayer_id)),
                floor: ep.floor,
                sublayer_id: ep.sublayer_id.clone(),
                to_floor: None,
                to_sublayer_id: None,
                x: ep.x,
                y: ep.y,
                z: ep.z,
                t_ms: ep.t_ms,
                duration_sec: None,
            });
        }

        let trimmed_title = title.trim();
        let mut desc = description.trim().to_string();
        if desc.is_empty() {
            let floors_str = if opt.stats.floors.is_empty() {
                "1F".to_string()
            } else {
                opt.stats
                    .floors
                    .iter()
                    .map(|f| format!("{f}F"))
                    .collect::<Vec<_>>()
                    .join(" / ")
            };
            desc = format!("{floors_str} 路线");
        }

        SavedRouteDoc {
            schema_version: "1.0.0",
            id: rid,
            map_id: "blackwater",
            map_version: index.map_version.clone(),
            title: if trimmed_title.is_empty() {
                "黑水基地跑图路线".to_string()
            } else {
                trimmed_title.to_string()
            },
            description: desc,
            source: source_label.to_string(),
            created_at: now.format("%Y-%m-%dT%H:%M:%SZ").to_string(),
            stats: opt.stats,
            segments: opt.settled_segments,
            stops: opt.stops,
            transitions: opt.transitions,
            timeline,
        }
    }
}
