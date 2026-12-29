#!/usr/bin/env python3
"""Offline Blackwater minimap localization & PlayerPose v1 JSONL emitter.

Examples:
  # Full-window screenshot (strips Windows title bar with --client-top-crop 40):
  python vision-lab/run_offline.py --image path/to/screenshot.webp --client-top-crop 40 --out-dir out/shot

  # Cropped minimap video (Matroska-safe sequential decoding using CAP_PROP_POS_MSEC):
  python vision-lab/run_offline.py --video path/to/clip.mkv --cx 500.35 --cy 313.28 --r-outer 100.04 --sample-fps 15 --out-dir out/clip
"""

from __future__ import annotations

import argparse
import json
import math
import time
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from calibration import (
    DEFAULT_ANCHOR,
    CircleGeom,
    detect_minimap_presence,
    estimate_circle_from_client,
    estimate_circle_from_frame,
    fit_outer_ring,
)
from features import MinimapFeatures, extract_minimap_features
from matcher import MapWorldIndex, MatchCandidate
from schema_check import validate_pose_stream
from tracker import PoseTracker

REPO_ROOT = Path(__file__).resolve().parents[1]


def _draw_debug_overlay(
    index: MapWorldIndex,
    feats: MinimapFeatures,
    cand: MatchCandidate | None,
    ev: dict[str, Any],
) -> np.ndarray:
    vis = feats.crop_bgr.copy()
    vis[feats.wall_edges] = (0, 235, 0)
    if cand is not None and cand.sublayer_id in index.slices:
        sl = index.slices[cand.sublayer_id]
        ey = sl.edge_yx[:, 0]
        ex = sl.edge_yx[:, 1]
        px = np.rint((ex - cand.u0) / cand.scale_crop_to_slice).astype(np.int32)
        py = np.rint((ey - cand.v0) / cand.scale_crop_to_slice).astype(np.int32)
        ok = (px >= 0) & (px < vis.shape[1]) & (py >= 0) & (py < vis.shape[0])
        vis[py[ok], px[ok]] = (255, 40, 255)

    cx_i, cy_i = int(round(feats.lcx)), int(round(feats.lcy))
    cv2.drawMarker(vis, (cx_i, cy_i), (0, 255, 255), cv2.MARKER_CROSS, 12, 1)

    if feats.yaw_deg is not None:
        ang = math.radians(feats.yaw_deg)
        cv2.line(vis, (cx_i, cy_i), (int(round(cx_i + 26 * math.sin(ang))), int(round(cy_i - 26 * math.cos(ang)))), (0, 140, 255), 2)
    if feats.view_yaw_deg is not None:
        ang = math.radians(feats.view_yaw_deg)
        cv2.line(vis, (cx_i, cy_i), (int(round(cx_i + 38 * math.sin(ang))), int(round(cy_i - 38 * math.cos(ang)))), (0, 255, 255), 1)

    label = f"t={ev['tCaptureMs']}ms {ev['status']} c={ev['confidence']:.2f}"
    if ev["pose"]:
        p = ev["pose"]
        label2 = f"{p['sublayerId']} ({p['x']:.1f},{p['z']:.1f}) y={p['yawDeg']}"
    elif ev["linkId"]:
        label2 = f"link={ev['linkId']}"
    else:
        label2 = "no pose"
    cv2.putText(vis, label, (6, 15), cv2.FONT_HERSHEY_SIMPLEX, 0.36, (255, 255, 255), 1, cv2.LINE_AA)
    cv2.putText(vis, label2, (6, vis.shape[0] - 8), cv2.FONT_HERSHEY_SIMPLEX, 0.34, (180, 255, 255), 1, cv2.LINE_AA)
    return vis


def _process_frame(
    frame_bgr: np.ndarray,
    t_ms: int,
    base_geom: CircleGeom,
    index: MapWorldIndex,
    tracker: PoseTracker,
    auto_refine_ring: bool = False,
) -> tuple[dict[str, Any], MatchCandidate | None, MinimapFeatures | None, float]:
    t0 = time.perf_counter()
    geom = base_geom
    presence = detect_minimap_presence(frame_bgr, geom)
    feats: MinimapFeatures | None = None
    if presence.present:
        if auto_refine_ring:
            refined, err, inliers = fit_outer_ring(frame_bgr, geom)
            if inliers >= 24 and err <= 1.2:
                geom = refined
        feats = extract_minimap_features(frame_bgr, geom, include_headings=True)
    ev, cand = tracker.step(t_ms, presence, feats, ppu=geom.ppu)
    dt_ms = (time.perf_counter() - t0) * 1000.0
    return ev, cand, feats, dt_ms


def _summarize(events: list[dict[str, Any]], latencies: list[float], valid_ok: bool, val_errs: list[str]) -> dict[str, Any]:
    counts: dict[str, int] = {}
    sublayers: dict[str, int] = {}
    links: dict[str, int] = {}
    confs = []
    for ev in events:
        counts[ev["status"]] = counts.get(ev["status"], 0) + 1
        if ev["pose"]:
            sid = ev["pose"]["sublayerId"]
            sublayers[sid] = sublayers.get(sid, 0) + 1
            confs.append(ev["confidence"])
        if ev["linkId"]:
            links[ev["linkId"]] = links.get(ev["linkId"], 0) + 1
    lat_arr = np.asarray(latencies, dtype=np.float64) if latencies else np.zeros(1)
    return {
        "totalEvents": len(events),
        "schemaValid": valid_ok,
        "validationErrorCount": len(val_errs),
        "validationErrorsSample": val_errs[:10],
        "statusCounts": counts,
        "sublayerCounts": sublayers,
        "transitionLinks": links,
        "confidenceMeanOnTracking": round(float(np.mean(confs)), 4) if confs else 0.0,
        "latencyMs": {
            "p50": round(float(np.percentile(lat_arr, 50)), 2),
            "p95": round(float(np.percentile(lat_arr, 95)), 2),
            "max": round(float(lat_arr.max()), 2),
            "mean": round(float(lat_arr.mean()), 2),
        },
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Blackwater offline minimap localization prototype")
    src = parser.add_mutually_exclusive_group(required=True)
    src.add_argument("--image", type=Path, help="Single window or client screenshot path")
    src.add_argument("--video", type=Path, help="Recorded gameplay video (.mkv/.mp4)")

    parser.add_argument("--map-version", default="v1.0.0")
    parser.add_argument("--session-id", default=None)
    parser.add_argument("--client-top-crop", type=int, default=0, help="Pixels to strip from top (e.g. 40px Windows title bar)")
    parser.add_argument("--client-side-crop", type=int, default=0, help="Pixels to strip from left/right/bottom border")
    parser.add_argument("--cx", type=float, default=None, help="Manual minimap center X (for pre-cropped clips)")
    parser.add_argument("--cy", type=float, default=None, help="Manual minimap center Y (for pre-cropped clips)")
    parser.add_argument("--r-outer", type=float, default=None, help="Manual minimap outer ring radius px")
    parser.add_argument("--sample-fps", type=float, default=15.0, help="Target processing rate for video input")
    parser.add_argument("--out-dir", type=Path, required=True, help="Output directory (kept outside repo for private runs)")
    parser.add_argument("--save-overlays", action="store_true", help="Save debug overlay PNGs")
    args = parser.parse_args()

    args.out_dir.mkdir(parents=True, exist_ok=True)
    index = MapWorldIndex(REPO_ROOT, map_version=args.map_version)
    session_id = args.session_id or f"vision-lab-{int(time.time())}"
    tracker = PoseTracker(index, session_id=session_id, source="replay")

    events: list[dict[str, Any]] = []
    latencies: list[float] = []
    overlays_dir = args.out_dir / "overlays"
    if args.save_overlays:
        overlays_dir.mkdir(parents=True, exist_ok=True)

    if args.image is not None:
        raw = cv2.imread(str(args.image))
        if raw is None:
            raise RuntimeError(f"Failed to read image: {args.image}")
        top = args.client_top_crop
        side = args.client_side_crop
        frame = raw[top : raw.shape[0] - side if side else raw.shape[0], side : raw.shape[1] - side if side else raw.shape[1]]
        if args.cx is not None and args.cy is not None and args.r_outer is not None:
            base_geom = CircleGeom(args.cx, args.cy, args.r_outer)
        else:
            guess = estimate_circle_from_client(frame.shape[1], frame.shape[0], DEFAULT_ANCHOR)
            base_geom, err, inliers = fit_outer_ring(frame, guess)
            print(f"[calib] client={frame.shape[1]}x{frame.shape[0]} fitted=({base_geom.cx:.2f},{base_geom.cy:.2f},r={base_geom.r_outer:.2f}) err={err:.2f}px n={inliers}")

        ev, cand, feats, dt_ms = _process_frame(frame, 0, base_geom, index, tracker, auto_refine_ring=False)
        events.append(ev)
        latencies.append(dt_ms)
        if args.save_overlays and feats is not None:
            cv2.imwrite(str(overlays_dir / "frame_0000_00000ms.png"), _draw_debug_overlay(index, feats, cand, ev))
        print(json.dumps(ev, ensure_ascii=False))
    else:
        cap = cv2.VideoCapture(str(args.video))
        if not cap.isOpened():
            raise RuntimeError(f"Failed to open video: {args.video}")
        min_step_ms = 1000.0 / max(0.5, args.sample_fps)
        next_t_ms = 0.0
        base_geom: CircleGeom | None = None
        manual_geom = args.cx is not None and args.cy is not None and args.r_outer is not None
        if manual_geom:
            base_geom = CircleGeom(args.cx, args.cy, args.r_outer)
        calib_samples: list[tuple[float, float, float]] = []
        calib_locked = manual_geom
        last_overlay_ms = -1000.0
        decoded = 0
        processed = 0

        while True:
            ok, raw = cap.read()
            if not ok:
                break
            decoded += 1
            t_ms = float(cap.get(cv2.CAP_PROP_POS_MSEC))
            if t_ms + 1e-3 < next_t_ms:
                continue
            next_t_ms = t_ms + min_step_ms

            top = args.client_top_crop
            side = args.client_side_crop
            frame = raw[top : raw.shape[0] - side if side else raw.shape[0], side : raw.shape[1] - side if side else raw.shape[1]]
            if base_geom is None or not calib_locked:
                guess = estimate_circle_from_frame(frame, DEFAULT_ANCHOR)
                refined, err, inliers = fit_outer_ring(frame, guess)
                pres_try = detect_minimap_presence(frame, refined)
                if pres_try.present and inliers >= 24 and err <= 1.1:
                    calib_samples.append((refined.cx, refined.cy, refined.r_outer))
                    base_geom = refined
                    if len(calib_samples) >= 3:
                        med = np.median(np.asarray(calib_samples, dtype=np.float64), axis=0)
                        base_geom = CircleGeom(float(med[0]), float(med[1]), float(med[2]))
                        calib_locked = True
                        print(f"[calib] client={frame.shape[1]}x{frame.shape[0]} locked=({base_geom.cx:.2f},{base_geom.cy:.2f},r={base_geom.r_outer:.2f}) err={err:.2f}px n={inliers}")
                else:
                    base_geom = guess

            ev, cand, feats, dt_ms = _process_frame(frame, int(round(t_ms)), base_geom, index, tracker, auto_refine_ring=False)
            events.append(ev)
            latencies.append(dt_ms)
            processed += 1

            if args.save_overlays and feats is not None and (t_ms - last_overlay_ms >= 950.0 or processed <= 2):
                cv2.imwrite(
                    str(overlays_dir / f"frame_{processed:04d}_{int(round(t_ms)):05d}ms.png"),
                    _draw_debug_overlay(index, feats, cand, ev),
                )
                last_overlay_ms = t_ms

        cap.release()
        print(f"[video] decoded={decoded} processed={processed} target_fps={args.sample_fps}")

    valid_ok, val_errs = validate_pose_stream(events, index)
    jsonl_path = args.out_dir / "player-pose.jsonl"
    with open(jsonl_path, "w", encoding="utf-8") as f:
        for ev in events:
            f.write(json.dumps(ev, ensure_ascii=False) + "\n")

    summary = _summarize(events, latencies, valid_ok, val_errs)
    report_path = args.out_dir / "summary.json"
    report_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"[done] wrote {jsonl_path} & {report_path}")
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    if not valid_ok:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
