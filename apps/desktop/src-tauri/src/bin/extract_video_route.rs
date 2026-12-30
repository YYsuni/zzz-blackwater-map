use std::env;
use std::fs;
use std::io::{self, BufReader, Read};
use std::path::PathBuf;

use blackwater_desktop_lib::vision::calibration::{
    detect_minimap_presence, estimate_circle_from_client, fit_outer_ring, CircleGeom,
    DEFAULT_ANCHOR,
};
use blackwater_desktop_lib::vision::features::extract_minimap_features;
use blackwater_desktop_lib::vision::matcher::MapWorldIndex;
use blackwater_desktop_lib::vision::route_optimizer::RouteOptimizer;
use blackwater_desktop_lib::vision::tracker::{PlayerPoseEvent, PoseTracker};
use blackwater_desktop_lib::vision::BgrImage;

fn median_3(vals: &mut [f64]) -> f64 {
    vals.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    vals[vals.len() / 2]
}

fn main() -> Result<(), String> {
    let args: Vec<String> = env::args().collect();
    let mut data_root = PathBuf::from(".");
    let mut out_path = PathBuf::from("route.json");
    let mut route_id = "video-route".to_string();
    let mut title = "黑水基地视频路线".to_string();
    let mut description = "".to_string();
    let mut full_w: usize = 1280;
    let mut full_h: usize = 720;
    let mut crop_x: usize = 900;
    let mut crop_y: usize = 60;
    let mut crop_w: usize = 360;
    let mut crop_h: usize = 340;
    let mut start_ms: i64 = 0;
    let mut end_ms: i64 = i64::MAX;
    let mut require_f1_spawn: bool = true;

    let mut i = 1;
    while i < args.len() {
        match args[i].as_str() {
            "--data-root" if i + 1 < args.len() => {
                data_root = PathBuf::from(&args[i + 1]);
                i += 2;
            }
            "--out" if i + 1 < args.len() => {
                out_path = PathBuf::from(&args[i + 1]);
                i += 2;
            }
            "--route-id" if i + 1 < args.len() => {
                route_id = args[i + 1].clone();
                i += 2;
            }
            "--title" if i + 1 < args.len() => {
                title = args[i + 1].clone();
                i += 2;
            }
            "--desc" if i + 1 < args.len() => {
                description = args[i + 1].clone();
                i += 2;
            }
            "--full-w" if i + 1 < args.len() => {
                full_w = args[i + 1].parse().unwrap_or(1280);
                i += 2;
            }
            "--full-h" if i + 1 < args.len() => {
                full_h = args[i + 1].parse().unwrap_or(720);
                i += 2;
            }
            "--crop-x" if i + 1 < args.len() => {
                crop_x = args[i + 1].parse().unwrap_or(900);
                i += 2;
            }
            "--crop-y" if i + 1 < args.len() => {
                crop_y = args[i + 1].parse().unwrap_or(60);
                i += 2;
            }
            "--crop-w" if i + 1 < args.len() => {
                crop_w = args[i + 1].parse().unwrap_or(360);
                i += 2;
            }
            "--crop-h" if i + 1 < args.len() => {
                crop_h = args[i + 1].parse().unwrap_or(340);
                i += 2;
            }
            "--start-ms" if i + 1 < args.len() => {
                start_ms = args[i + 1].parse().unwrap_or(0);
                i += 2;
            }
            "--end-ms" if i + 1 < args.len() => {
                end_ms = args[i + 1].parse().unwrap_or(i64::MAX);
                i += 2;
            }
            "--allow-any-spawn" => {
                require_f1_spawn = false;
                i += 1;
            }
            _ => i += 1,
        }
    }

    eprintln!("[extract] Loading MapWorldIndex from {:?}...", data_root);
    let index = MapWorldIndex::load(&data_root, "v1.0.0", 20.0)?;
    let optimizer = RouteOptimizer::new(&index);
    let mut tracker = PoseTracker::new("v1.0.0", format!("video-{}", route_id), "video-extract");

    let base_full = estimate_circle_from_client(full_w, full_h, DEFAULT_ANCHOR);
    let base_geom = CircleGeom {
        cx: base_full.cx - crop_x as f64,
        cy: base_full.cy - crop_y as f64,
        r_outer: base_full.r_outer,
    };
    eprintln!(
        "[extract] Base geom in crop ({}x{} at {},{}): cx={:.2}, cy={:.2}, r={:.2}",
        crop_w, crop_h, crop_x, crop_y, base_geom.cx, base_geom.cy, base_geom.r_outer
    );

    let stdin = io::stdin();
    let mut reader = BufReader::with_capacity(4 * 1024 * 1024, stdin.lock());
    let frame_bytes = crop_w * crop_h * 3;
    let mut header = [0u8; 8];
    let mut buf = vec![0u8; frame_bytes];

    let mut calibrated = false;
    let mut ring_offset = (0.0f64, 0.0f64, 0.0f64);
    let mut calib_samples: Vec<(f64, f64, f64)> = Vec::new();
    let mut events: Vec<PlayerPoseEvent> = Vec::new();
    let mut pending_f1: Vec<PlayerPoseEvent> = Vec::new();
    let mut f1_spawn_locked = !require_f1_spawn;
    let mut total_frames = 0usize;
    let mut tracked_frames = 0usize;

    loop {
        match reader.read_exact(&mut header) {
            Ok(()) => {}
            Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => break,
            Err(e) => return Err(format!("stdin header read failed: {e}")),
        }
        let t_ms = i64::from_le_bytes(header);
        if let Err(e) = reader.read_exact(&mut buf) {
            return Err(format!("stdin frame read failed at t={t_ms}: {e}"));
        }
        if t_ms < start_ms || t_ms > end_ms {
            continue;
        }
        total_frames += 1;

        let frame_bgr = BgrImage {
            width: crop_w,
            height: crop_h,
            data: buf.clone(),
        };

        let mut geom = CircleGeom {
            cx: base_geom.cx + ring_offset.0,
            cy: base_geom.cy + ring_offset.1,
            r_outer: (base_geom.r_outer + ring_offset.2).max(30.0),
        };

        let presence = detect_minimap_presence(&frame_bgr, geom, DEFAULT_ANCHOR);
        let mut feats = None;
        if presence.present {
            if !calibrated {
                let (refined, fit_err, inliers) = fit_outer_ring(&frame_bgr, geom, 24);
                if inliers >= 24 && fit_err <= 1.2 {
                    let ndx = ring_offset.0 + (refined.cx - geom.cx);
                    let ndy = ring_offset.1 + (refined.cy - geom.cy);
                    let ndr = ring_offset.2 + (refined.r_outer - geom.r_outer);
                    calib_samples.push((ndx, ndy, ndr));
                    if calib_samples.len() >= 3 {
                        let mut dxs: Vec<f64> = calib_samples.iter().map(|v| v.0).collect();
                        let mut dys: Vec<f64> = calib_samples.iter().map(|v| v.1).collect();
                        let mut drs: Vec<f64> = calib_samples.iter().map(|v| v.2).collect();
                        ring_offset = (
                            median_3(&mut dxs),
                            median_3(&mut dys),
                            median_3(&mut drs),
                        );
                        calibrated = true;
                        eprintln!(
                            "[extract] Ring calibrated: offset=({:.2}, {:.2}, {:.2}), err={:.2}",
                            ring_offset.0, ring_offset.1, ring_offset.2, fit_err
                        );
                    }
                    geom = refined;
                }
            }
            feats = Some(extract_minimap_features(&frame_bgr, geom, true));
        }

        let (ev, _cand) = tracker.step(&index, t_ms, presence, feats.as_ref(), geom.ppu());

        // Enforce 1F spawn prior: in Blackwater Base players always spawn on 1F.
        // Reject any pre-match UI false positives that mistakenly match 2F/3F before 1F lock.
        if !f1_spawn_locked {
            if ev.status == "tracking" {
                if let Some(ref pose) = ev.pose {
                    if pose.floor == 1 {
                        pending_f1.push(ev.clone());
                        if pending_f1.len() >= 3 {
                            f1_spawn_locked = true;
                            eprintln!(
                                "[extract] 1F spawn locked at t={:.1}s ({}, {:.1}, {:.1})",
                                pending_f1[0].t_capture_ms as f64 / 1000.0,
                                pending_f1[0].pose.as_ref().unwrap().sublayer_id,
                                pending_f1[0].pose.as_ref().unwrap().x,
                                pending_f1[0].pose.as_ref().unwrap().z
                            );
                            for pev in pending_f1.drain(..) {
                                tracked_frames += 1;
                                events.push(pev);
                            }
                        }
                    } else {
                        // False non-1F match before spawn lock -> reset tracker cleanly
                        pending_f1.clear();
                        tracker = PoseTracker::new(
                            "v1.0.0",
                            format!("video-{}", route_id),
                            "video-extract",
                        );
                    }
                }
            } else {
                pending_f1.clear();
            }
            continue;
        }

        if ev.status == "tracking" {
            tracked_frames += 1;
        }
        events.push(ev);

        if total_frames % 500 == 0 {
            eprintln!(
                "[extract] Processed {} frames (t={:.1}s), tracked={}",
                total_frames,
                t_ms as f64 / 1000.0,
                tracked_frames
            );
        }
    }

    eprintln!(
        "[extract] Done reading {} frames, tracked={}. Running RouteOptimizer...",
        total_frames, tracked_frames
    );

    let doc = optimizer.build_saved_route_doc(
        &index,
        &events,
        &title,
        &description,
        Some(&route_id),
        "curated",
    );

    eprintln!(
        "[extract] Built route '{}': raw={}, settled={}, duration={:.1}s, floors={:?}, stops={}, transitions={}",
        doc.id,
        doc.stats.raw_points,
        doc.stats.settled_points,
        doc.stats.duration_sec,
        doc.stats.floors,
        doc.stats.stop_count,
        doc.stats.transition_count
    );

    let json = serde_json::to_string_pretty(&doc).map_err(|e| format!("serialize failed: {e}"))?;
    if let Some(parent) = out_path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| format!("mkdir failed: {e}"))?;
        }
    }
    fs::write(&out_path, format!("{json}\n")).map_err(|e| format!("write failed: {e}"))?;
    eprintln!("[extract] Wrote {:?}", out_path);
    Ok(())
}
