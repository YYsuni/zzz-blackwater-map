"""Multi-sublayer Symmetric Chamfer matcher & exact surface height resolver.

Reuses generated/blackwater/<mapVersion>/slices/<sublayerId>/{edges.png,distance.f32,slice.json}
and maps/blackwater/<mapVersion>/{geometry.json,links.json} with the exact same coordinate
and slope-interpolation conventions as packages/map-core/src/coords.ts.
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from features import MinimapFeatures


@dataclass(frozen=True)
class SliceData:
    floor: int
    sublayer_id: str
    sublayer_name: str
    x0: float
    z0: float
    width: int
    height: int
    pixels_per_unit: float
    walkable: np.ndarray
    edges: np.ndarray
    edge_yx: np.ndarray  # (N, 2) array of (v, u) coordinates where edges > 0
    distance: np.ndarray  # float32 (H, W)
    distance_trunc: np.ndarray  # float32 (H, W) capped at max_chamfer


@dataclass(frozen=True)
class MatchCandidate:
    floor: int
    sublayer_id: str
    x: float
    z: float
    sym_chamfer: float
    fwd_chamfer: float
    rev_chamfer: float
    inlier_ratio: float
    margin_vs_runner_up: float
    confidence: float
    used_local_window: bool
    u0: float
    v0: float
    scale_crop_to_slice: float


@dataclass(frozen=True)
class SurfaceHit:
    surface_id: str
    floor: int
    sublayer_id: str
    y: float
    snapped_dist: float


def _point_in_polygon_xz(x: float, z: float, flat_xz: list[float]) -> bool:
    inside = False
    n = len(flat_xz) // 2
    j = n - 1
    for i in range(n):
        xi, zi = flat_xz[2 * i], flat_xz[2 * i + 1]
        xj, zj = flat_xz[2 * j], flat_xz[2 * j + 1]
        if ((zi > z) != (zj > z)) and (x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def _interpolate_slope_y(x: float, z: float, slope: dict[str, Any]) -> float | None:
    a, b, c = slope["vertices"]
    det_t = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2])
    if abs(det_t) < 1e-9:
        return None
    l1 = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det_t
    l2 = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det_t
    l3 = 1.0 - l1 - l2
    if l1 < -1e-4 or l2 < -1e-4 or l3 < -1e-4:
        return None
    return float(l1 * a[1] + l2 * b[1] + l3 * c[1])


def _dist_point_to_seg(px: float, pz: float, ax: float, az: float, bx: float, bz: float) -> float:
    dx, dz = bx - ax, bz - az
    len2 = dx * dx + dz * dz
    if len2 < 1e-12:
        return math.hypot(px - ax, pz - az)
    t = max(0.0, min(1.0, ((px - ax) * dx + (pz - az) * dz) / len2))
    return math.hypot(px - (ax + t * dx), pz - (az + t * dz))


def _dist_to_polygon_edge(px: float, pz: float, flat_xz: list[float]) -> float:
    best = float("inf")
    n = len(flat_xz) // 2
    for i in range(n):
        j = (i + 1) % n
        d = _dist_point_to_seg(px, pz, flat_xz[2 * i], flat_xz[2 * i + 1], flat_xz[2 * j], flat_xz[2 * j + 1])
        if d < best:
            best = d
    return best


class MapWorldIndex:
    """Holds all 9 slice rasters, walkable geometry, and verified navigable links."""

    def __init__(self, repo_root: Path, map_version: str = "v1.0.0", max_chamfer_px: float = 8.0):
        self.repo_root = repo_root
        self.map_version = map_version
        self.max_chamfer_px = max_chamfer_px

        slices_dir = repo_root / "generated" / "blackwater" / map_version / "slices"
        bundle_dir = repo_root / "maps" / "blackwater" / map_version

        self.slices: dict[str, SliceData] = {}
        for d in sorted(slices_dir.iterdir()):
            if not d.is_dir():
                continue
            meta = json.loads((d / "slice.json").read_text(encoding="utf-8"))
            walk = cv2.imread(str(d / "walkable.png"), cv2.IMREAD_GRAYSCALE)
            edge = cv2.imread(str(d / "edges.png"), cv2.IMREAD_GRAYSCALE)
            dist = np.fromfile(str(d / "distance.f32"), dtype="<f4").reshape(meta["height"], meta["width"])
            ey, ex = np.where(edge > 0)
            self.slices[d.name] = SliceData(
                floor=int(meta["floor"]),
                sublayer_id=str(meta["sublayerId"]),
                sublayer_name=str(meta["sublayerName"]),
                x0=float(meta["origin"]["x0"]),
                z0=float(meta["origin"]["z0"]),
                width=int(meta["width"]),
                height=int(meta["height"]),
                pixels_per_unit=float(meta["pixelsPerUnit"]),
                walkable=walk,
                edges=edge,
                edge_yx=np.column_stack([ey, ex]).astype(np.float32),
                distance=dist,
                distance_trunc=np.minimum(dist, max_chamfer_px).astype(np.float32),
            )

        self.geometry = json.loads((bundle_dir / "geometry.json").read_text(encoding="utf-8"))
        self.links_doc = json.loads((bundle_dir / "links.json").read_text(encoding="utf-8"))

        self.surfaces_by_sub: dict[str, list[dict[str, Any]]] = {}
        for s in self.geometry["surfaces"]:
            if not s.get("isBase", False):
                self.surfaces_by_sub.setdefault(s["sublayerId"], []).append(s)

        self.slopes_by_sub: dict[str, list[dict[str, Any]]] = {}
        for sl in self.geometry["slopes"]:
            if not sl.get("isBase", False):
                self.slopes_by_sub.setdefault(sl["sublayerId"], []).append(sl)

        # Match PoseSessionController's exact eligibility rule for transition linkIds
        self.verified_links: list[dict[str, Any]] = [
            lk
            for lk in self.links_doc["links"]
            if lk.get("navigable", False)
            and lk.get("verification") not in ("unverified", "visual-confirmed-mechanism-pending")
        ]

    def resolve_surface(
        self,
        floor: int,
        sublayer_id: str,
        x: float,
        z: float,
        prev_y: float | None = None,
        snap_tolerance: float = 1.2,
    ) -> SurfaceHit | None:
        """Resolve exact walkable (surfaceId, y) in an explicit (floor, sublayerId)."""
        hits: list[SurfaceHit] = []
        for s in self.surfaces_by_sub.get(sublayer_id, []):
            if s["floor"] != floor:
                continue
            bb = s["bbox"]
            if x < bb["minX"] or x > bb["maxX"] or z < bb["minZ"] or z > bb["maxZ"]:
                continue
            if not _point_in_polygon_xz(x, z, s["outer"]):
                continue
            if any(_point_in_polygon_xz(x, z, hole) for hole in s.get("holes", [])):
                continue
            hits.append(SurfaceHit(s["id"], floor, sublayer_id, float(s["topY"]), 0.0))

        for sl in self.slopes_by_sub.get(sublayer_id, []):
            if sl["floor"] != floor:
                continue
            sy = _interpolate_slope_y(x, z, sl)
            if sy is not None:
                hits.append(SurfaceHit(sl["id"], floor, sublayer_id, sy, 0.0))

        if len(hits) == 1:
            return hits[0]
        if len(hits) > 1:
            if prev_y is not None:
                hits.sort(key=lambda h: abs(h.y - prev_y))
                return hits[0]
            # Prefer slope if covering same XY, otherwise lowest surface? Keep deterministic order.
            hits.sort(key=lambda h: (0 if h.surface_id.startswith("slope-") else 1, h.y))
            return hits[0]

        # Small boundary tolerance for sub-unit chamfer quantization near walls, pillars (holes), doorways, or slopes
        best: tuple[float, SurfaceHit] | None = None
        for s in self.surfaces_by_sub.get(sublayer_id, []):
            if s["floor"] != floor:
                continue
            d = _dist_to_polygon_edge(x, z, s["outer"])
            for hole in s.get("holes", []):
                dh = _dist_to_polygon_edge(x, z, hole)
                if dh < d:
                    d = dh
            if d <= snap_tolerance and (best is None or d < best[0]):
                best = (d, SurfaceHit(s["id"], floor, sublayer_id, float(s["topY"]), d))
        for sl in self.slopes_by_sub.get(sublayer_id, []):
            if sl["floor"] != floor:
                continue
            verts = sl["vertices"]
            tri_flat = [verts[0][0], verts[0][2], verts[1][0], verts[1][2], verts[2][0], verts[2][2]]
            d = _dist_to_polygon_edge(x, z, tri_flat)
            if d <= snap_tolerance and (best is None or d < best[0]):
                avg_y = (verts[0][1] + verts[1][1] + verts[2][1]) / 3.0
                best = (d, SurfaceHit(sl["id"], floor, sublayer_id, float(avg_y), d))
        return best[1] if best is not None else None

    def find_nearby_link(
        self,
        floor: int,
        sublayer_id: str,
        x: float,
        z: float,
        max_dist: float = 8.5,
    ) -> tuple[dict[str, Any], str] | None:
        """Find nearest verified navigable link endpoint from last reliable pose."""
        best: tuple[float, dict[str, Any], str] | None = None
        for lk in self.verified_links:
            for side, other_side in (("from", "to"), ("to", "from")):
                if lk.get("direction") == "one_way" and side == "to":
                    continue
                ep = lk[side]
                if ep["floor"] != floor or ep["sublayerId"] != sublayer_id:
                    continue
                anchor = ep.get("walkableAnchor") or ep["position"]
                pos = ep["position"]
                d = min(
                    math.hypot(x - float(anchor["x"]), z - float(anchor["z"])),
                    math.hypot(x - float(pos["x"]), z - float(pos["z"])),
                )
                if d <= max_dist and (best is None or d < best[0]):
                    best = (d, lk, lk[other_side]["sublayerId"])
        if best is None:
            return None
        return best[1], best[2]


def _score_alignment_detail(
    sl: SliceData,
    feats: MinimapFeatures,
    u0: float,
    v0: float,
    f_scale: float,
    fwd_chamfer: float,
    max_rev_px: float = 12.0,
) -> tuple[float, float, float]:
    """Compute reverse chamfer (model -> obs edges) and inlier ratio inside valid_mask.

    Crucial real-game insight: in multi-height junctions (e.g., 1f-main near surf-walk-010),
    ZZZ simultaneously renders adjacent sublayer geometry (e.g., 1f-hub-mid) on the minimap.
    Weighting reverse chamfer & model-edge inlier rate prevents extra visible sublayer walls
    from rejecting an otherwise exact pixel-locked match!
    """
    ey = sl.edge_yx[:, 0]
    ex = sl.edge_yx[:, 1]
    cxe = (ex - u0) / f_scale
    cye = (ey - v0) / f_scale
    ch, cw = feats.valid_mask.shape
    inb = (cxe >= 0.0) & (cxe < cw - 1.0) & (cye >= 0.0) & (cye < ch - 1.0)
    if not np.any(inb):
        return 0.65 * 5.0 + 0.35 * fwd_chamfer, 10.0, 0.0

    cxi = np.rint(cxe[inb]).astype(np.int32)
    cyi = np.rint(cye[inb]).astype(np.int32)
    vm = feats.valid_mask[cyi, cxi]
    n_vis = int(vm.sum())
    if n_vis < 15:
        return 0.65 * 5.0 + 0.35 * fwd_chamfer, 10.0, 0.0

    dists_crop = feats.obs_dt[cyi[vm], cxi[vm]]
    rev = float(np.minimum(dists_crop, max_rev_px).mean()) * f_scale
    inlier_ratio = float((dists_crop <= 3.0).mean())
    # Smoothly cap fwd chamfer whenever model edges align well so co-rendered adjacent sublayers
    # (e.g., 1f-hub-mid beside 1f-main) or transient laser/halo overlays never cause cliff dropouts.
    if inlier_ratio >= 0.78 and rev <= 1.65:
        fwd_robust = min(fwd_chamfer, 2.55)
    elif inlier_ratio >= 0.62 and rev <= 1.35:
        fwd_robust = min(fwd_chamfer, 2.75)
    elif inlier_ratio >= 0.50 and rev <= 1.55:
        fwd_robust = min(fwd_chamfer, 3.30)
    else:
        fwd_robust = fwd_chamfer
    sym = 0.62 * rev + 0.38 * fwd_robust
    return sym, rev, inlier_ratio


def _sym_to_confidence(sym_chamfer: float, inlier_ratio: float, margin: float, edge_count: int) -> float:
    """Convert raw chamfer metrics into an honest [0, 1] quality score."""
    if edge_count < 30:
        return 0.0
    # Typical clean lock: sym ~0.7..1.1 slice px, inlier ~0.65..0.95, margin ~1.0..3.0
    chamfer_q = float(np.clip(1.0 - (sym_chamfer - 0.65) / 1.85, 0.0, 1.0))
    inlier_q = float(np.clip((inlier_ratio - 0.25) / 0.65, 0.0, 1.0))
    margin_q = float(np.clip(margin / 1.2, 0.0, 1.0))
    edge_q = float(np.clip((edge_count - 25.0) / 120.0, 0.2, 1.0))
    score = (0.48 * chamfer_q + 0.27 * inlier_q + 0.25 * margin_q) * (0.7 + 0.3 * edge_q)
    return float(np.clip(score, 0.0, 1.0))


def _match_single_slice(
    sl: SliceData,
    feats: MinimapFeatures,
    ppu: float,
    search_center_xz: tuple[float, float] | None = None,
    search_radius_units: float = 16.0,
) -> tuple[float, float, float, float, float, float, float, float, float] | None:
    """Match wall_edges against one slice (full or bounded local window).

    Returns (sym, fwd, rev, inlier_ratio, wx, wz, u0, v0, f_scale) or None if insufficient edges.
    """
    eff_ppu = ppu * max(1e-3, getattr(feats, "scale_factor", 1.0))
    f_scale = sl.pixels_per_unit / eff_ppu
    tw = max(3, int(round(feats.wall_edges.shape[1] * f_scale)))
    th = max(3, int(round(feats.wall_edges.shape[0] * f_scale)))
    ws = (
        cv2.resize(feats.wall_edges.astype(np.float32), (tw, th), interpolation=cv2.INTER_AREA) > 0.12
    ).astype(np.float32)
    cnt = float(ws.sum())
    if cnt < 18.0:
        return None

    if search_center_xz is not None:
        su = (search_center_xz[0] - sl.x0) * sl.pixels_per_unit
        sv = (search_center_xz[1] - sl.z0) * sl.pixels_per_unit
        margin_px = int(math.ceil(search_radius_units * sl.pixels_per_unit))
        # Template center offset is (lcx*f_scale, lcy*f_scale)
        tcx = feats.lcx * f_scale
        tcy = feats.lcy * f_scale
        u0_min = int(math.floor(su - tcx)) - margin_px
        u0_max = int(math.ceil(su - tcx)) + margin_px
        v0_min = int(math.floor(sv - tcy)) - margin_px
        v0_max = int(math.ceil(sv - tcy)) + margin_px

        # Build padded sub-region of distance_trunc corresponding to [u0_min..u0_max+tw, v0_min..v0_max+th]
        req_u1, req_u2 = u0_min, u0_max + tw
        req_v1, req_v2 = v0_min, v0_max + th
        sub_h, sub_w = req_v2 - req_v1, req_u2 - req_u1
        dp = np.full((sub_h, sub_w), 16.0, dtype=np.float32)
        src_u1, src_u2 = max(0, req_u1), min(sl.width, req_u2)
        src_v1, src_v2 = max(0, req_v1), min(sl.height, req_v2)
        if src_u2 <= src_u1 or src_v2 <= src_v1:
            return None
        dp[src_v1 - req_v1 : src_v2 - req_v1, src_u1 - req_u1 : src_u2 - req_u1] = sl.distance_trunc[
            src_v1:src_v2, src_u1:src_u2
        ]
        res = cv2.matchTemplate(dp, ws, cv2.TM_CCORR)
        base_u0, base_v0 = float(u0_min), float(v0_min)
    else:
        pad = max(tw, th) // 2 + 2
        dp = np.pad(sl.distance_trunc, pad, mode="constant", constant_values=16.0)
        res = cv2.matchTemplate(dp, ws, cv2.TM_CCORR)
        base_u0, base_v0 = float(-pad), float(-pad)

    # Extract up to 5 well-separated local minima by capped forward chamfer,
    # then refine each with exact reverse chamfer + player-on-walkable consistency!
    fwd_map = res / cnt
    work = fwd_map.copy()
    sup_r = max(6, int(round(6.0 * sl.pixels_per_unit)))
    best_tuple = None
    for _ in range(5):
        mv, _, ml, _ = cv2.minMaxLoc(work)
        if mv >= 6.0 and best_tuple is not None:
            break
        u0 = base_u0 + float(ml[0])
        v0 = base_v0 + float(ml[1])
        fwd = float(mv)
        sym, rev, inlier_ratio = _score_alignment_detail(sl, feats, u0, v0, f_scale, fwd)
        wx = sl.x0 + (u0 + feats.lcx * f_scale) / sl.pixels_per_unit
        wz = sl.z0 + (v0 + feats.lcy * f_scale) / sl.pixels_per_unit
        # Strongly prefer hypotheses where the player arrow actually lies on/near this slice's walkable area!
        pu = int(round((wx - sl.x0) * sl.pixels_per_unit))
        pv = int(round((wz - sl.z0) * sl.pixels_per_unit))
        on_walk = False
        if 0 <= pu < sl.width and 0 <= pv < sl.height:
            # Allow small 2-slice-px (~1 map unit) tolerance around shaft/elevator openings
            y1w, y2w = max(0, pv - 2), min(sl.height, pv + 3)
            x1w, x2w = max(0, pu - 2), min(sl.width, pu + 3)
            on_walk = bool(np.any(sl.walkable[y1w:y2w, x1w:x2w] > 0))
        rank_sym = sym if on_walk else sym + 1.8
        if best_tuple is None or rank_sym < best_tuple[0]:
            best_tuple = (rank_sym, sym, fwd, rev, inlier_ratio, wx, wz, u0, v0, f_scale)
        # Suppress neighborhood for next candidate peak
        sx1, sx2 = max(0, ml[0] - sup_r), min(work.shape[1], ml[0] + sup_r + 1)
        sy1, sy2 = max(0, ml[1] - sup_r), min(work.shape[0], ml[1] + sup_r + 1)
        work[sy1:sy2, sx1:sx2] = 99.0

    if best_tuple is None:
        return None
    _, sym, fwd, rev, inlier_ratio, wx, wz, u0, v0, f_scale = best_tuple
    return sym, fwd, rev, inlier_ratio, wx, wz, u0, v0, f_scale


def match_frame(
    index: MapWorldIndex,
    feats: MinimapFeatures,
    ppu: float,
    preferred_sublayer: str | None = None,
    predicted_xz: tuple[float, float] | None = None,
    local_radius_units: float = 14.0,
    local_accept_sym: float = 1.55,
    candidate_sublayers: list[str] | None = None,
) -> MatchCandidate | None:
    """Fast local tracking with automatic fallback to global 9-slice Symmetric Chamfer search."""
    if feats.edge_count < 20:
        return None

    # 1. Fast local tracking window around Kalman prediction
    if preferred_sublayer and predicted_xz and preferred_sublayer in index.slices:
        sl = index.slices[preferred_sublayer]
        local = _match_single_slice(sl, feats, ppu, predicted_xz, local_radius_units)
        if local is not None and local[0] <= local_accept_sym:
            sym, fwd, rev, inlier, wx, wz, u0, v0, f_scale = local
            # Use nominal separation margin in continuous local track (re-verified globally on drift)
            est_margin = max(0.0, 2.5 - sym)
            conf = _sym_to_confidence(sym, inlier, est_margin, feats.edge_count)
            return MatchCandidate(
                floor=sl.floor,
                sublayer_id=sl.sublayer_id,
                x=wx,
                z=wz,
                sym_chamfer=sym,
                fwd_chamfer=fwd,
                rev_chamfer=rev,
                inlier_ratio=inlier,
                margin_vs_runner_up=est_margin,
                confidence=conf,
                used_local_window=True,
                u0=u0,
                v0=v0,
                scale_crop_to_slice=f_scale,
            )

    # 2. Global search across candidate_sublayers (or all 9 sublayers)
    sub_ids = candidate_sublayers if candidate_sublayers else list(index.slices.keys())
    scored: list[tuple[float, SliceData, tuple[float, float, float, float, float, float, float, float, float]]] = []
    for sid in sub_ids:
        sl = index.slices[sid]
        out = _match_single_slice(sl, feats, ppu)
        if out is not None:
            scored.append((out[0], sl, out))

    if not scored:
        return None
    scored.sort(key=lambda item: item[0])
    best_sym, best_sl, best_out = scored[0]
    runner_sym = scored[1][0] if len(scored) > 1 else best_sym + 2.0
    margin = runner_sym - best_sym

    sym, fwd, rev, inlier, wx, wz, u0, v0, f_scale = best_out
    conf = _sym_to_confidence(sym, inlier, margin, feats.edge_count)
    return MatchCandidate(
        floor=best_sl.floor,
        sublayer_id=best_sl.sublayer_id,
        x=wx,
        z=wz,
        sym_chamfer=sym,
        fwd_chamfer=fwd,
        rev_chamfer=rev,
        inlier_ratio=inlier,
        margin_vs_runner_up=margin,
        confidence=conf,
        used_local_window=False,
        u0=u0,
        v0=v0,
        scale_crop_to_slice=f_scale,
    )
