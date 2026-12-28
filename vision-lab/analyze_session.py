#!/usr/bin/env python3
"""Summarize a recorded live telemetry session (telemetry.jsonl) for rapid field tuning."""

from __future__ import annotations

import argparse
import json
import math
from collections import Counter
from pathlib import Path
from typing import Any

import numpy as np


def _find_latest_log(root: Path) -> Path:
    if root.is_file():
        return root
    logs = sorted(root.glob("**/telemetry.jsonl"), key=lambda p: p.stat().st_mtime, reverse=True)
    if not logs:
        raise SystemExit(f"No telemetry.jsonl found under {root}")
    return logs[0]


def main() -> None:
    parser = argparse.ArgumentParser(description="Analyze live Blackwater localization session logs")
    parser.add_argument("path", type=Path, help="Path to telemetry.jsonl or log directory")
    args = parser.parse_args()

    log_path = _find_latest_log(args.path)
    recs: list[dict[str, Any]] = []
    for line in log_path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line:
            try:
                recs.append(json.loads(line))
            except Exception:
                pass

    if not recs:
        print(f"Empty log: {log_path}")
        return

    statuses = Counter()
    sublayers = Counter()
    reasons = Counter()
    links = Counter()
    latencies = []
    syms = []
    inliers = []
    confs = []
    jumps = []
    transitions = []
    snaps = []

    prev_sub = None
    prev_xz = None
    prev_t = None

    for r in recs:
        ev = r["event"]
        st = ev["status"]
        statuses[st] += 1
        latencies.append(float(r.get("latencyMs", 0.0)))
        if r.get("rejectReason"):
            reasons[str(r["rejectReason"]).split("(")[0]] += 1
        if ev.get("linkId"):
            links[ev["linkId"]] += 1
        if r.get("snapshot"):
            snaps.append((ev["tCaptureMs"], st, r.get("rejectReason"), r["snapshot"]))

        m = r.get("match")
        if m and st == "tracking":
            syms.append(float(m["sym"]))
            inliers.append(float(m["inlier"]))
            confs.append(float(ev["confidence"]))

        p = ev.get("pose")
        if p:
            sub = p["sublayerId"]
            sublayers[sub] += 1
            xz = (float(p["x"]), float(p["z"]))
            t = int(ev["tCaptureMs"])
            if prev_sub is not None and sub != prev_sub:
                transitions.append((t, prev_sub, sub, round(xz[0], 1), round(xz[1], 1), ev["confidence"]))
            elif prev_sub == sub and prev_xz is not None and prev_t is not None and (t - prev_t) <= 600:
                d = math.hypot(xz[0] - prev_xz[0], xz[1] - prev_xz[1])
                if d > 8.0:
                    jumps.append((t, sub, round(d, 1), prev_xz, xz, round(ev["confidence"], 2)))
            prev_sub, prev_xz, prev_t = sub, xz, t

    t0 = recs[0]["event"]["tCaptureMs"]
    t1 = recs[-1]["event"]["tCaptureMs"]
    dur_s = max(0.0, (t1 - t0) / 1000.0)
    visible_frames = sum(1 for r in recs if r.get("presence", {}).get("present"))
    track_frames = statuses["tracking"]

    print(f"=== Session: {log_path.parent.name} ({len(recs)} frames, {dur_s:.1f}s) ===")
    print(f"Capture: {recs[-1].get('capture')}")
    print(f"Statuses: {dict(statuses)}")
    if visible_frames:
        print(f"Tracking recall on minimap-visible frames: {track_frames}/{visible_frames} ({100.0 * track_frames / visible_frames:.1f}%)")
    print(f"Sublayers: {dict(sublayers)}")
    print(f"Transition links: {dict(links)}")
    print(f"Reject reasons: {dict(reasons)}")
    if confs:
        print(f"Tracking quality: conf_mean={np.mean(confs):.3f}, sym_p50={np.median(syms):.3f}, sym_p95={np.percentile(syms, 95):.3f}, inlier_mean={np.mean(inliers):.3f}")
    if latencies:
        print(f"Latency ms: p50={np.percentile(latencies, 50):.1f}, p95={np.percentile(latencies, 95):.1f}, max={np.max(latencies):.1f}")
    if transitions:
        print(f"Sublayer changes ({len(transitions)}):")
        for tr in transitions[:20]:
            print(f"  t={tr[0]:6d}ms: {tr[1]} -> {tr[2]} @ ({tr[3]}, {tr[4]}) c={tr[5]:.2f}")
    if jumps:
        print(f"Large same-sublayer jumps >8u ({len(jumps)}):")
        for j in jumps[:15]:
            print(f"  t={j[0]:6d}ms {j[1]} d={j[2]}u ({j[3][0]:.1f},{j[3][1]:.1f})->({j[4][0]:.1f},{j[4][1]:.1f}) c={j[5]}")
    print(f"Saved minimap-only snapshots: {len(snaps)} in {log_path.parent / 'snapshots'}")
    for sn in snaps[:20]:
        print(f"  {sn[3]} (t={sn[0]}ms st={sn[1]} reason={sn[2]})")


if __name__ == "__main__":
    main()
