use std::path::{Path, PathBuf};
use std::time::Instant;

use blackwater_desktop_lib::vision::calibration::{
    detect_minimap_presence, estimate_circle_from_frame, fit_outer_ring, CircleGeom, DEFAULT_ANCHOR,
};
use blackwater_desktop_lib::vision::features::extract_minimap_features;
use blackwater_desktop_lib::vision::matcher::MapWorldIndex;
use blackwater_desktop_lib::vision::route_optimizer::RouteOptimizer;
use blackwater_desktop_lib::vision::tracker::PoseTracker;
use blackwater_desktop_lib::vision::{bgr_to_hsv_pixel, distance_transform_l2, BgrImage};

fn repo_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .ancestors()
        .nth(3)
        .unwrap()
        .to_path_buf()
}

fn load_bgr_image(path: &Path) -> BgrImage {
    let rgb = image::open(path).expect("open image").to_rgb8();
    let w = rgb.width() as usize;
    let h = rgb.height() as usize;
    let raw = rgb.into_raw();
    let mut bgr = Vec::with_capacity(raw.len());
    for px in raw.as_chunks::<3>().0 {
        bgr.push(px[2]);
        bgr.push(px[1]);
        bgr.push(px[0]);
    }
    BgrImage {
        width: w,
        height: h,
        data: bgr,
    }
}

#[test]
fn unit_primitives_and_world_index_load() {
    // Verify OpenCV HSV convention: pure yellow (BGR=0,255,255) -> H=30, S=255, V=255
    assert_eq!(bgr_to_hsv_pixel(0, 255, 255), [30, 255, 255]);
    // Pure red (BGR=0,0,255) -> H=0, S=255, V=255
    assert_eq!(bgr_to_hsv_pixel(0, 0, 255), [0, 255, 255]);
    // Pure green (BGR=0,255,0) -> H=60, S=255, V=255
    assert_eq!(bgr_to_hsv_pixel(0, 255, 0), [60, 255, 255]);

    // Verify exact Euclidean distance transform
    let mut mask = vec![false; 25];
    mask[12] = true; // center (2, 2) of 5x5
    let dt = distance_transform_l2(&mask, 5, 5);
    assert!((dt[12] - 0.0).abs() < 1e-5);
    assert!((dt[13] - 1.0).abs() < 1e-5);
    assert!((dt[0] - (8.0f32).sqrt()).abs() < 1e-4);

    // Load all 9 map slices + geometry + verified links + features
    let idx = MapWorldIndex::load(&repo_root(), "v1.0.0", 8.0).expect("load MapWorldIndex");
    assert_eq!(idx.slices.len(), 9, "expected 9 sublayer slices");
    assert!(!idx.verified_links.is_empty(), "expected verified links");
    assert!(!idx.loot_items.is_empty(), "expected loot items");
    let _opt = RouteOptimizer::new(&idx);
}

#[test]
fn parity_against_python_reference_frames_if_present() {
    let dir = match std::env::var("BW_PARITY_DIR") {
        Ok(v) if !v.is_empty() => PathBuf::from(v),
        _ => return,
    };
    let manifest_path = dir.join("python_ref.json");
    if !manifest_path.is_file() {
        return;
    }

    let raw = std::fs::read_to_string(&manifest_path).expect("read python_ref.json");
    let entries: Vec<serde_json::Value> = serde_json::from_str(&raw).expect("parse python_ref");

    let idx = MapWorldIndex::load(&repo_root(), "v1.0.0", 8.0).expect("load MapWorldIndex");
    let optimizer = RouteOptimizer::new(&idx);
    let mut tracker = PoseTracker::new("v1.0.0", "rust-parity".to_string(), "replay");

    let mut locked_geom: Option<CircleGeom> = None;
    let mut calib_samples: Vec<(f64, f64, f64)> = Vec::new();
    let mut events = Vec::new();
    let mut matched_both = 0usize;
    let mut same_sublayer = 0usize;
    let mut pos_diffs: Vec<f64> = Vec::new();
    let mut latencies_ms = Vec::new();

    for entry in &entries {
        let fname = entry["file"].as_str().unwrap();
        let t_ms = entry["tMs"].as_i64().unwrap();
        let frame = load_bgr_image(&dir.join(fname));

        let mut geom = locked_geom.unwrap_or_else(|| estimate_circle_from_frame(&frame, DEFAULT_ANCHOR));
        let t0 = Instant::now();
        let presence = detect_minimap_presence(&frame, geom, DEFAULT_ANCHOR);
        let feats = if presence.present {
            if locked_geom.is_none() {
                let (refined, err, inliers) = fit_outer_ring(&frame, geom, 24);
                if inliers >= 24 && err <= 1.1 {
                    calib_samples.push((refined.cx, refined.cy, refined.r_outer));
                    if calib_samples.len() >= 3 {
                        let mut cxs: Vec<f64> = calib_samples.iter().map(|v| v.0).collect();
                        let mut cys: Vec<f64> = calib_samples.iter().map(|v| v.1).collect();
                        let mut rs: Vec<f64> = calib_samples.iter().map(|v| v.2).collect();
                        cxs.sort_by(|a, b| a.total_cmp(b));
                        cys.sort_by(|a, b| a.total_cmp(b));
                        rs.sort_by(|a, b| a.total_cmp(b));
                        locked_geom = Some(CircleGeom {
                            cx: cxs[1],
                            cy: cys[1],
                            r_outer: rs[1],
                        });
                    }
                    geom = refined;
                }
            }
            Some(extract_minimap_features(&frame, geom, true))
        } else {
            None
        };

        let (ev, cand) = tracker.step(&idx, t_ms, presence, feats.as_ref(), geom.ppu());
        latencies_ms.push(t0.elapsed().as_secs_f64() * 1000.0);

        let py_status = entry["status"].as_str().unwrap_or("");
        if ev.status == "tracking" && py_status == "tracking" {
            matched_both += 1;
            let rp = ev.pose.as_ref().unwrap();
            let pp = &entry["pose"];
            let py_sub = pp["sublayerId"].as_str().unwrap();
            let py_x = pp["x"].as_f64().unwrap();
            let py_z = pp["z"].as_f64().unwrap();
            if rp.sublayer_id == py_sub {
                same_sublayer += 1;
                let diff = (rp.x - py_x).hypot(rp.z - py_z);
                pos_diffs.push(diff);
            } else {
                eprintln!(
                    "sublayer diff on {fname}: rust={} ({:.1},{:.1}) vs py={} ({:.1},{:.1})",
                    rp.sublayer_id, rp.x, rp.z, py_sub, py_x, py_z
                );
            }
        } else if ev.status != py_status {
            eprintln!(
                "status diff on {fname}: rust={} (present={}, edges={}, sym={:?}) vs py={}",
                ev.status,
                presence.present,
                feats.as_ref().map(|f| f.edge_count).unwrap_or(0),
                cand.as_ref().map(|c| c.sym_chamfer),
                py_status
            );
        }
        events.push(ev);
    }

    let doc = optimizer.build_saved_route_doc(&idx, &events, "Parity Test", "", None, "replay");
    latencies_ms.sort_by(|a, b| a.total_cmp(b));
    pos_diffs.sort_by(|a, b| a.total_cmp(b));
    let median_diff = pos_diffs.get(pos_diffs.len() / 2).copied().unwrap_or(99.0);
    let max_pos_diff = pos_diffs.last().copied().unwrap_or(99.0);
    let median_ms = latencies_ms[latencies_ms.len() / 2];
    let p95_ms = latencies_ms[(latencies_ms.len() * 95 / 100).min(latencies_ms.len() - 1)];
    eprintln!(
        "PARITY SUMMARY: frames={}, both_tracking={}, same_sublayer={}/{}, median_pos_diff={:.2}u, max_pos_diff={:.2}u, median_ms={:.2}ms, p95_ms={:.2}ms, route_segments={}",
        entries.len(),
        matched_both,
        same_sublayer,
        matched_both,
        median_diff,
        max_pos_diff,
        median_ms,
        p95_ms,
        doc.segments.len()
    );
    assert!(matched_both >= 10, "expected >=10 mutually tracked frames");
    assert_eq!(same_sublayer, matched_both, "sublayer mismatch vs Python");
    assert!(
        median_diff < 1.0,
        "median position divergence too large: {median_diff:.2} units"
    );
    assert!(
        max_pos_diff < 5.0,
        "max position divergence too large: {max_pos_diff:.2} units"
    );
}
