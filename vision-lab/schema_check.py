"""Strict offline validator matching contracts/player-pose.v1.schema.json & PoseSessionController."""

from __future__ import annotations

import math
from typing import Any

from matcher import MapWorldIndex

ALLOWED_ROOT_KEYS = {
    "v",
    "mapId",
    "mapVersion",
    "sessionId",
    "source",
    "seq",
    "tCaptureMs",
    "status",
    "confidence",
    "pose",
    "linkId",
}
ALLOWED_POSE_KEYS = {
    "floor",
    "sublayerId",
    "surfaceId",
    "x",
    "y",
    "z",
    "yawDeg",
    "viewYawDeg",
    "viewFovDeg",
}
VALID_SOURCES = {"sim", "vision", "replay"}
VALID_STATUSES = {"tracking", "uncertain", "transition", "lost"}


def _non_blank_str(v: Any, max_len: int = 96) -> bool:
    return isinstance(v, str) and 1 <= len(v) <= max_len and any(not ch.isspace() for ch in v)


def _is_finite_num(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(float(v))


def validate_pose_stream(events: list[dict[str, Any]], index: MapWorldIndex) -> tuple[bool, list[str]]:
    """Verify schema, reference integrity, monotonic seq, and non-decreasing timestamps."""
    errors: list[str] = []
    valid_surfaces: dict[str, tuple[int, str]] = {}
    for s in index.geometry["surfaces"]:
        if not s.get("isBase", False):
            valid_surfaces[s["id"]] = (int(s["floor"]), str(s["sublayerId"]))
    for sl in index.geometry["slopes"]:
        if not sl.get("isBase", False):
            valid_surfaces[sl["id"]] = (int(sl["floor"]), str(sl["sublayerId"]))
    valid_links = {str(lk["id"]) for lk in index.verified_links}

    last_seq: int | None = None
    last_t: int | None = None
    session_id: str | None = None

    for idx, ev in enumerate(events):
        if set(ev.keys()) != ALLOWED_ROOT_KEYS:
            errors.append(f"[{idx}] key mismatch: {sorted(ev.keys())}")
            continue
        if ev["v"] != 1 or ev["mapId"] != "blackwater":
            errors.append(f"[{idx}] invalid v/mapId")
        if ev["mapVersion"] != index.map_version:
            errors.append(f"[{idx}] mapVersion mismatch: {ev['mapVersion']} != {index.map_version}")
        if not _non_blank_str(ev["sessionId"]):
            errors.append(f"[{idx}] invalid sessionId")
        elif session_id is None:
            session_id = ev["sessionId"]
        elif ev["sessionId"] != session_id:
            errors.append(f"[{idx}] sessionId changed mid-stream")
        if ev["source"] not in VALID_SOURCES:
            errors.append(f"[{idx}] invalid source: {ev['source']}")
        if not isinstance(ev["seq"], int) or isinstance(ev["seq"], bool) or ev["seq"] < 0:
            errors.append(f"[{idx}] invalid seq: {ev['seq']}")
        elif last_seq is not None and ev["seq"] <= last_seq:
            errors.append(f"[{idx}] non-monotonic seq: {ev['seq']} <= {last_seq}")
        else:
            last_seq = ev["seq"]
        if not isinstance(ev["tCaptureMs"], int) or isinstance(ev["tCaptureMs"], bool) or ev["tCaptureMs"] < 0:
            errors.append(f"[{idx}] invalid tCaptureMs: {ev['tCaptureMs']}")
        elif last_t is not None and ev["tCaptureMs"] < last_t:
            errors.append(f"[{idx}] regressing tCaptureMs: {ev['tCaptureMs']} < {last_t}")
        else:
            last_t = ev["tCaptureMs"]
        if ev["status"] not in VALID_STATUSES:
            errors.append(f"[{idx}] invalid status: {ev['status']}")
        if not _is_finite_num(ev["confidence"]) or not (0.0 <= float(ev["confidence"]) <= 1.0):
            errors.append(f"[{idx}] invalid confidence: {ev['confidence']}")

        st = ev["status"]
        if st == "tracking":
            p = ev["pose"]
            if not isinstance(p, dict) or set(p.keys()) != ALLOWED_POSE_KEYS:
                errors.append(f"[{idx}] tracking requires valid pose object")
            else:
                surf = valid_surfaces.get(p["surfaceId"])
                if surf is None:
                    errors.append(f"[{idx}] unknown surfaceId: {p['surfaceId']}")
                elif surf != (p["floor"], p["sublayerId"]):
                    errors.append(f"[{idx}] surface layer mismatch: {p['surfaceId']}")
                for k in ("x", "y", "z"):
                    if not _is_finite_num(p[k]):
                        errors.append(f"[{idx}] pose.{k} not finite")
                if p["yawDeg"] is not None and (not _is_finite_num(p["yawDeg"]) or not (0.0 <= p["yawDeg"] < 360.0)):
                    errors.append(f"[{idx}] pose.yawDeg out of range: {p['yawDeg']}")
                if p["viewYawDeg"] is not None and (
                    not _is_finite_num(p["viewYawDeg"]) or not (0.0 <= p["viewYawDeg"] < 360.0)
                ):
                    errors.append(f"[{idx}] pose.viewYawDeg out of range: {p['viewYawDeg']}")
                if p["viewFovDeg"] is not None and (
                    not _is_finite_num(p["viewFovDeg"]) or not (0.0 < p["viewFovDeg"] < 180.0)
                ):
                    errors.append(f"[{idx}] pose.viewFovDeg out of range: {p['viewFovDeg']}")
                if p["viewYawDeg"] is None and p["viewFovDeg"] is not None:
                    errors.append(f"[{idx}] viewFovDeg must be null when viewYawDeg is null")
        elif ev["pose"] is not None:
            errors.append(f"[{idx}] {st} requires pose=null")

        if st == "transition":
            if ev["linkId"] not in valid_links:
                errors.append(f"[{idx}] invalid or unverified linkId: {ev['linkId']}")
        elif ev["linkId"] is not None:
            errors.append(f"[{idx}] {st} requires linkId=null")

    return len(errors) == 0, errors
