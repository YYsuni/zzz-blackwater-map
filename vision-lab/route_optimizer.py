"""Rolling & offline tactical route optimizer for Blackwater Base localization runs.

Capabilities:
  1. Rolling live boundary: leaves the active live tail untouched (last `settle_sec` seconds,
     or if the player moved little in those seconds, everything within `settle_dist` units of
     the current position) and ONLY optimizes the settled historical prefix.
  2. Outlier & single-frame glitch suppression (teleport spikes & brief sublayer bounces).
  3. Combat / Stay cluster consolidation: detects areas where the player lingers or paces
     back and forth (e.g. combat encounters, prolonged looting), merges the tangled loop into
     a clean walkable anchor point, and emits a structured StopMarker.
  4. Walkable-grid A* gap bridging: heals gaps caused by chests, locked doors, brief UI hides,
     or video cuts along real walkable corridors (using generated `walkable.png` + `distance.f32`
     wall-clearance bias), NEVER cutting across walls.
  5. Verified elevator / platform transition stitching via `links.json`.
  6. Polyline simplification (RDP) + walkable-verified smoothing for crisp 3D tactical ribbons.
"""

from __future__ import annotations

import heapq
import json
import math
import time
from dataclasses import dataclass
from typing import Any

import cv2
import numpy as np

from matcher import MapWorldIndex, SliceData

SUBLAYER_NAMES_ZH = {
    "1f-main": "1F 主能源层",
    "1f-hub-mid": "1F 枢纽中层",
    "1f-hub-upper": "1F 枢纽上层",
    "1f-lower": "1F 底层通道",
    "2f-lower": "2F 实验下层",
    "2f-upper": "2F 实验上层",
    "2f-vip": "2F 顶层走廊",
    "3f-manor": "3F 阿塔庄园",
    "3f-memory": "3F 记忆展厅",
}


@dataclass
class RawPoint:
    seq: int
    t_ms: int
    floor: int
    sublayer_id: str
    surface_id: str
    x: float
    y: float
    z: float
    confidence: float


class WalkableGridRouter:
    """Fast 2x-downsampled 8-connected A* router over a slice's walkable mask with wall-centering bias."""

    def __init__(self, index: MapWorldIndex, downsample: int = 2):
        self.index = index
        self.ds = max(1, downsample)
        self._grids: dict[str, tuple[np.ndarray, np.ndarray, float]] = {}

    def _get_grid(self, sublayer_id: str) -> tuple[SliceData, np.ndarray, np.ndarray, float] | None:
        sl = self.index.slices.get(sublayer_id)
        if sl is None:
            return None
        cached = self._grids.get(sublayer_id)
        if cached is None:
            gh = max(4, sl.height // self.ds)
            gw = max(4, sl.width // self.ds)
            # Dilate slightly by 1px before downsampling so narrow doorways never pinch shut
            walk_dil = cv2.dilate((sl.walkable > 0).astype(np.uint8), np.ones((3, 3), dtype=np.uint8))
            walk_ds = cv2.resize(walk_dil, (gw, gh), interpolation=cv2.INTER_AREA) > 0.15
            # Clearance from nearest wall/edge in downsampled cells (prefer corridor centerline)
            dt_ds = cv2.distanceTransform(walk_ds.astype(np.uint8), cv2.DIST_L2, 3)
            eff_ppu = sl.pixels_per_unit * (gw / float(sl.width))
            cached = (walk_ds, dt_ds, eff_ppu)
            self._grids[sublayer_id] = cached
        return sl, cached[0], cached[1], cached[2]

    def _snap_walkable(self, walk: np.ndarray, gx: int, gy: int, max_r: int = 8) -> tuple[int, int] | None:
        h, w = walk.shape
        gx = max(0, min(w - 1, gx))
        gy = max(0, min(h - 1, gy))
        if walk[gy, gx]:
            return gx, gy
        for r in range(1, max_r + 1):
            best: tuple[float, int, int] | None = None
            for dy in range(-r, r + 1):
                ny = gy + dy
                if ny < 0 or ny >= h:
                    continue
                for dx in range(-r, r + 1):
                    if abs(dx) != r and abs(dy) != r:
                        continue
                    nx = gx + dx
                    if 0 <= nx < w and walk[ny, nx]:
                        d2 = dx * dx + dy * dy
                        if best is None or d2 < best[0]:
                            best = (d2, nx, ny)
            if best is not None:
                return best[1], best[2]
        return None

    def find_path(
        self,
        sublayer_id: str,
        start_xz: tuple[float, float],
        goal_xz: tuple[float, float],
        max_expansions: int = 12000,
    ) -> list[tuple[float, float]] | None:
        """Find walkable corridor path in map units (x, z), or None if disconnected."""
        ginfo = self._get_grid(sublayer_id)
        if ginfo is None:
            return None
        sl, walk, dt, eff_ppu = ginfo
        h, w = walk.shape

        sx = int(round((start_xz[0] - sl.x0) * eff_ppu))
        sy = int(round((start_xz[1] - sl.z0) * eff_ppu))
        gx = int(round((goal_xz[0] - sl.x0) * eff_ppu))
        gy = int(round((goal_xz[1] - sl.z0) * eff_ppu))

        s_cell = self._snap_walkable(walk, sx, sy)
        g_cell = self._snap_walkable(walk, gx, gy)
        if s_cell is None or g_cell is None:
            return None
        if s_cell == g_cell:
            return [start_xz, goal_xz]

        # Fast line-of-sight check first: if straight line stays on walkable, no A* needed
        if self._line_walkable(walk, s_cell[0], s_cell[1], g_cell[0], g_cell[1]):
            return [start_xz, goal_xz]

        sx0, sy0 = s_cell
        gx0, gy0 = g_cell
        start_idx = sy0 * w + sx0
        goal_idx = gy0 * w + gx0

        g_score: dict[int, float] = {start_idx: 0.0}
        came_from: dict[int, int] = {}
        heap: list[tuple[float, int]] = [(math.hypot(gx0 - sx0, gy0 - sy0), start_idx)]
        visited: set[int] = set()

        neighbors = (
            (1, 0, 1.0),
            (-1, 0, 1.0),
            (0, 1, 1.0),
            (0, -1, 1.0),
            (1, 1, 1.4142),
            (1, -1, 1.4142),
            (-1, 1, 1.4142),
            (-1, -1, 1.4142),
        )

        expansions = 0
        found = False
        while heap and expansions < max_expansions:
            _, cur = heapq.heappop(heap)
            if cur in visited:
                continue
            visited.add(cur)
            if cur == goal_idx:
                found = True
                break
            expansions += 1
            cy, cx = divmod(cur, w)
            base_g = g_score[cur]

            for dx, dy, step_cost in neighbors:
                nx, ny = cx + dx, cy + dy
                if nx < 0 or nx >= w or ny < 0 or ny >= h or not walk[ny, nx]:
                    continue
                nidx = ny * w + nx
                if nidx in visited:
                    continue
                # Gentle wall-hugging penalty so bridged routes ride smoothly down corridor centers
                clr = float(dt[ny, nx])
                wall_pen = 0.25 if clr <= 1.2 else (0.08 if clr <= 2.2 else 0.0)
                ng = base_g + step_cost + wall_pen
                if ng < g_score.get(nidx, 1e18):
                    g_score[nidx] = ng
                    came_from[nidx] = cur
                    h_val = math.hypot(gx0 - nx, gy0 - ny)
                    heapq.heappush(heap, (ng + h_val, nidx))

        if not found:
            return None

        # Reconstruct grid path and pull string-pulled waypoints in world coordinates
        cells: list[tuple[int, int]] = []
        cur = goal_idx
        while cur != start_idx:
            cy, cx = divmod(cur, w)
            cells.append((cx, cy))
            cur = came_from[cur]
        cells.append((sx0, sy0))
        cells.reverse()

        # Greedy line-of-sight string pulling so diagonal staircases become clean corridor legs
        pulled: list[tuple[int, int]] = [cells[0]]
        anchor = 0
        while anchor < len(cells) - 1:
            far = len(cells) - 1
            while far > anchor + 1:
                if self._line_walkable(walk, cells[anchor][0], cells[anchor][1], cells[far][0], cells[far][1]):
                    break
                far -= 1
            pulled.append(cells[far])
            anchor = far

        world_pts: list[tuple[float, float]] = [start_xz]
        for cx, cy in pulled[1:-1]:
            wx = sl.x0 + cx / eff_ppu
            wz = sl.z0 + cy / eff_ppu
            world_pts.append((wx, wz))
        world_pts.append(goal_xz)
        return world_pts

    @staticmethod
    def _line_walkable(walk: np.ndarray, x0: int, y0: int, x1: int, y1: int) -> bool:
        steps = max(abs(x1 - x0), abs(y1 - y0))
        if steps <= 1:
            return True
        for i in range(1, steps):
            t = i / float(steps)
            x = int(round(x0 + (x1 - x0) * t))
            y = int(round(y0 + (y1 - y0) * t))
            if not walk[y, x]:
                return False
        return True

    def is_segment_walkable(self, sublayer_id: str, a_xz: tuple[float, float], b_xz: tuple[float, float]) -> bool:
        ginfo = self._get_grid(sublayer_id)
        if ginfo is None:
            return False
        sl, walk, _, eff_ppu = ginfo
        h, w = walk.shape
        x0 = max(0, min(w - 1, int(round((a_xz[0] - sl.x0) * eff_ppu))))
        y0 = max(0, min(h - 1, int(round((a_xz[1] - sl.z0) * eff_ppu))))
        x1 = max(0, min(w - 1, int(round((b_xz[0] - sl.x0) * eff_ppu))))
        y1 = max(0, min(h - 1, int(round((b_xz[1] - sl.z0) * eff_ppu))))
        return self._line_walkable(walk, x0, y0, x1, y1)


def _point_to_segment_dist(px: float, pz: float, ax: float, az: float, bx: float, bz: float) -> float:
    """Exact Euclidean distance from point (px, pz) to finite line segment (ax, az)-(bx, bz).

    Crucial for out-and-back dead-end corridors (e.g. pulling a switch and turning 180 deg back):
    infinite-line distance drops collinear turnaround tips past segment endpoints!
    """
    dx, dz = bx - ax, bz - az
    len2 = dx * dx + dz * dz
    if len2 < 1e-12:
        return math.hypot(px - ax, pz - az)
    t = max(0.0, min(1.0, ((px - ax) * dx + (pz - az) * dz) / len2))
    return math.hypot(px - (ax + t * dx), pz - (az + t * dz))


def _rdp_indices(pts: list[tuple[float, float]], eps: float) -> list[int]:
    if len(pts) <= 2:
        return list(range(len(pts)))
    keep = [False] * len(pts)
    keep[0] = True
    keep[-1] = True
    stack: list[tuple[int, int]] = [(0, len(pts) - 1)]
    while stack:
        i0, i1 = stack.pop()
        ax, az = pts[i0]
        bx, bz = pts[i1]
        max_d = -1.0
        max_idx = -1
        for k in range(i0 + 1, i1):
            px, pz = pts[k]
            d = _point_to_segment_dist(px, pz, ax, az, bx, bz)
            if d > max_d:
                max_d = d
                max_idx = k
        if max_d > eps and max_idx > i0:
            keep[max_idx] = True
            stack.append((i0, max_idx))
            stack.append((max_idx, i1))
    return [i for i, flag in enumerate(keep) if flag]


def _extract_raw_points(events: list[dict[str, Any]]) -> list[RawPoint]:
    out: list[RawPoint] = []
    for ev in events:
        if ev.get("status") != "tracking":
            continue
        p = ev.get("pose")
        if not p:
            continue
        out.append(
            RawPoint(
                seq=int(ev.get("seq", len(out))),
                t_ms=int(ev.get("tCaptureMs", 0)),
                floor=int(p["floor"]),
                sublayer_id=str(p["sublayerId"]),
                surface_id=str(p["surfaceId"]),
                x=float(p["x"]),
                y=float(p["y"]),
                z=float(p["z"]),
                confidence=float(ev.get("confidence", 0.5)),
            )
        )
    return out


def _compute_settled_split_index(
    pts: list[RawPoint],
    settle_sec: float = 5.0,
    settle_dist: float = 14.0,
) -> int:
    """Return split index `k` such that `pts[:k]` is settled history and `pts[k:]` is untouched live tail.

    Rule requested by user:
    - Always leave the last `settle_sec` (e.g. 5s) untouched.
    - If the player hasn't moved much during those 5s (max displacement from current pos < `settle_dist`),
      switch to a distance cutoff: keep walking backwards until the player has moved > `settle_dist`
      away from the current location (or changed sublayer), so stationary/combat clusters aren't
      prematurely collapsed while the player is still standing/fighting there.
    """
    n = len(pts)
    if n < 3:
        return 0
    head = pts[-1]
    t_cut_ms = head.t_ms - int(round(settle_sec * 1000.0))

    # Find index of first point within last `settle_sec` seconds
    idx_time = n - 1
    max_move_in_window = 0.0
    while idx_time > 0 and pts[idx_time - 1].t_ms >= t_cut_ms:
        idx_time -= 1
        p = pts[idx_time]
        if p.sublayer_id != head.sublayer_id:
            max_move_in_window = 999.0
        else:
            d = math.hypot(p.x - head.x, p.z - head.z)
            if d > max_move_in_window:
                max_move_in_window = d

    if max_move_in_window >= settle_dist:
        # Player moved significantly in the last 5 seconds -> time cutoff is clean
        return idx_time

    # Player hasn't moved much in the last 5 seconds -> extend live tail backwards by distance
    idx_dist = idx_time
    while idx_dist > 0:
        prev = pts[idx_dist - 1]
        if prev.sublayer_id != head.sublayer_id:
            break
        if math.hypot(prev.x - head.x, prev.z - head.z) > settle_dist:
            break
        idx_dist -= 1
    return idx_dist


def _suppress_glitches(pts: list[RawPoint]) -> list[RawPoint]:
    """Remove 1-2 frame teleport spikes and tiny sublayer bounces (<1.2s A->B->A)."""
    if len(pts) < 4:
        return list(pts)

    # Pass 1: remove tiny sublayer flickers (<= 3 frames and < 1.2s sandwiched by same sublayer)
    runs: list[list[RawPoint]] = []
    for p in pts:
        if not runs or runs[-1][0].sublayer_id != p.sublayer_id:
            runs.append([p])
        else:
            runs[-1].append(p)

    cleaned_runs: list[RawPoint] = []
    for i, r in enumerate(runs):
        dur = (r[-1].t_ms - r[0].t_ms) / 1000.0
        if (
            0 < i < len(runs) - 1
            and len(r) <= 3
            and dur < 1.2
            and runs[i - 1][0].sublayer_id == runs[i + 1][0].sublayer_id
        ):
            continue
        cleaned_runs.extend(r)

    # Pass 2: remove isolated same-sublayer spatial spikes (jumps >16u away from both neighbors)
    out: list[RawPoint] = []
    m = len(cleaned_runs)
    for i, p in enumerate(cleaned_runs):
        if 0 < i < m - 1:
            a = cleaned_runs[i - 1]
            b = cleaned_runs[i + 1]
            if a.sublayer_id == p.sublayer_id == b.sublayer_id:
                d_ap = math.hypot(p.x - a.x, p.z - a.z)
                d_pb = math.hypot(b.x - p.x, b.z - p.z)
                d_ab = math.hypot(b.x - a.x, b.z - a.z)
                if d_ap > 14.0 and d_pb > 14.0 and d_ab < 12.0:
                    continue
        out.append(p)
    return out


def _classify_stop_from_map(
    floor: int,
    sublayer_id: str,
    x: float,
    z: float,
    dur_sec: float,
    loot_items: list[dict[str, Any]],
    tactical_features: list[dict[str, Any]],
    pulled_switches: set[str] | None = None,
) -> tuple[str, str, str]:
    """Classify a consolidated dwell stop honestly using real map POIs (switches, keycards, red rooms, loot chests).

    Returns (kind, label, detail) where kind is 'interact' | 'loot' | 'stay'.
    """
    near_loots = [
        l
        for l in loot_items
        if l.get("floor") == floor
        and l.get("sublayerId") == sublayer_id
        and math.hypot(x - float(l["position"]["x"]), z - float(l["position"]["z"])) <= 16.5
    ]
    near_tact: list[tuple[float, dict[str, Any]]] = []
    for t in tactical_features:
        if t.get("floor") != floor or t.get("sublayerId") != sublayer_id:
            continue
        p = t.get("position") or {}
        d = math.hypot(x - float(p.get("x", 9999.0)), z - float(p.get("z", 9999.0)))
        if d <= 16.0:
            near_tact.append((d, t))
    near_tact.sort(key=lambda item: item[0])

    room_name = ""
    if near_loots:
        near_loots.sort(key=lambda l: math.hypot(x - float(l["position"]["x"]), z - float(l["position"]["z"])))
        room_name = str(near_loots[0].get("roomName") or "").strip()

    # 1. Power switch (only if not already pulled earlier in this run!) & keycard interaction
    for d, t in near_tact:
        cat = str(t.get("category", ""))
        tid = str(t.get("id", ""))
        if cat == "power_switch" and d <= 10.0:
            if pulled_switches is None or tid not in pulled_switches:
                if pulled_switches is not None:
                    pulled_switches.add(tid)
                return "interact", "拉闸", ""
    for d, t in near_tact:
        cat = str(t.get("category", ""))
        if cat == "keycard" and d <= 9.5:
            return "interact", "房卡", ""

    # 2. Red keycard room / chest looting zone
    for d, t in near_tact:
        if str(t.get("category", "")) == "red_room" and d <= 10.5:
            return "loot", "红房", ""

    if len(near_loots) >= 1:
        place = room_name
        return "loot", f"开箱 · {place}" if place else "开箱", ""

    # 3. General dwell
    return "stay", "停留", ""


def _detect_and_merge_stays(
    seg_pts: list[RawPoint],
    index: MapWorldIndex,
    stop_counter: list[int],
    loot_items: list[dict[str, Any]],
    tactical_features: list[dict[str, Any]],
    pulled_switches: set[str],
    cluster_radius: float = 11.5,
    min_stay_sec: float = 10.0,
    min_combat_sec: float = 8.0,
    min_combat_path: float = 24.0,
) -> tuple[list[RawPoint], list[dict[str, Any]]]:
    """Consolidate lingering / looting regions AND detect brief first-visit power switch pulls."""
    n = len(seg_pts)
    if n < 2:
        return seg_pts, []

    sub = seg_pts[0].sublayer_id
    floor = seg_pts[0].floor
    sub_switches = [
        t
        for t in tactical_features
        if t.get("category") == "power_switch"
        and t.get("floor") == floor
        and t.get("sublayerId") == sub
        and str(t.get("id", "")) not in pulled_switches
    ]

    # Pre-scan for any first-visit power switch touch (within 6.5u, even if pull cutscene only took ~1.5-3s)
    switch_anchors: dict[int, dict[str, Any]] = {}
    for sw in sub_switches:
        sp = sw["position"]
        sx, sz = float(sp["x"]), float(sp["z"])
        best_i = -1
        best_d = 6.5
        for idx_p, pt in enumerate(seg_pts):
            d = math.hypot(pt.x - sx, pt.z - sz)
            if d < best_d:
                best_d = d
                best_i = idx_p
        if best_i >= 0:
            switch_anchors[best_i] = sw

    merged: list[RawPoint] = []
    stops: list[dict[str, Any]] = []
    i = 0
    while i < n:
        # Emit brief first-visit switch pull directly if not swallowed by a larger cluster
        if i in switch_anchors:
            sw = switch_anchors[i]
            tid = str(sw.get("id", ""))
            if tid not in pulled_switches:
                pulled_switches.add(tid)
                pt = seg_pts[i]
                sp = sw["position"]
                stop_counter[0] += 1
                stops.append(
                    {
                        "id": f"stop-{stop_counter[0]:02d}",
                        "kind": "interact",
                        "label": "拉闸",
                        "detail": "",
                        "floor": floor,
                        "sublayerId": sub,
                        "surfaceId": pt.surface_id,
                        "x": round(pt.x, 3),
                        "y": round(pt.y, 3),
                        "z": round(pt.z, 3),
                        "startMs": pt.t_ms,
                        "endMs": pt.t_ms + 1500,
                        "durationSec": 2.0,
                        "pathLength": 0.0,
                        "radius": round(math.hypot(pt.x - float(sp["x"]), pt.z - float(sp["z"])), 1),
                    }
                )
                merged.append(pt)
                i += 1
                continue

        cx = seg_pts[i].x
        cz = seg_pts[i].z
        j = i + 1
        sum_x = cx
        sum_z = cz
        path_len = 0.0
        while j < n:
            if seg_pts[j].t_ms - seg_pts[j - 1].t_ms > 18000:
                break
            nx, nz = seg_pts[j].x, seg_pts[j].z
            cnt = j - i + 1
            cand_cx = (sum_x + nx) / cnt
            cand_cz = (sum_z + nz) / cnt
            if math.hypot(nx - cand_cx, nz - cand_cz) > cluster_radius:
                break
            if math.hypot(seg_pts[i].x - cand_cx, seg_pts[i].z - cand_cz) > cluster_radius * 1.25:
                break
            path_len += math.hypot(nx - seg_pts[j - 1].x, nz - seg_pts[j - 1].z)
            sum_x += nx
            sum_z += nz
            cx, cz = cand_cx, cand_cz
            j += 1

        cluster = seg_pts[i:j]
        dur_sec = (cluster[-1].t_ms - cluster[0].t_ms) / 1000.0
        net_disp = math.hypot(cluster[-1].x - cluster[0].x, cluster[-1].z - cluster[0].z)
        max_r = max((math.hypot(p.x - cx, p.z - cz) for p in cluster), default=0.0)

        # Check if an unpulled power switch falls inside this cluster!
        cluster_sw_idx = next((idx_k for idx_k in range(i, j) if idx_k in switch_anchors and str(switch_anchors[idx_k].get("id", "")) not in pulled_switches), None)

        is_pacing = (
            len(cluster) >= 6
            and dur_sec >= min_combat_sec
            and path_len >= min_combat_path
            and path_len >= max(24.0, net_disp * 2.4)
        )
        is_stay = len(cluster) >= 6 and dur_sec >= min_stay_sec and max_r <= cluster_radius * 1.25

        if is_pacing or is_stay:
            if cluster_sw_idx is not None:
                # Anchor directly on the visited switch point instead of pulling back to hallway centroid!
                sw = switch_anchors[cluster_sw_idx]
                pulled_switches.add(str(sw.get("id", "")))
                sw_pt = seg_pts[cluster_sw_idx]
                ax, ay, az, asurf = sw_pt.x, sw_pt.y, sw_pt.z, sw_pt.surface_id
                kind, label, detail = "interact", "拉闸", ""
            else:
                medoid = min(cluster, key=lambda p: math.hypot(p.x - cx, p.z - cz))
                hit = index.resolve_surface(
                    medoid.floor, medoid.sublayer_id, cx, cz, prev_y=medoid.y, snap_tolerance=2.0
                )
                ax = cx if hit is not None else medoid.x
                az = cz if hit is not None else medoid.z
                ay = hit.y if hit is not None else medoid.y
                asurf = hit.surface_id if hit is not None else medoid.surface_id
                kind, label, detail = _classify_stop_from_map(
                    medoid.floor, medoid.sublayer_id, ax, az, dur_sec, loot_items, tactical_features, pulled_switches
                )

            if (
                cluster_sw_idx is None
                and stops
                and stops[-1]["sublayerId"] == sub
                and stops[-1]["kind"] != "interact"
                and (cluster[0].t_ms - stops[-1]["endMs"]) <= 12000
                and math.hypot(ax - stops[-1]["x"], az - stops[-1]["z"]) <= 16.0
            ):
                prev_st = stops[-1]
                new_dur = (cluster[-1].t_ms - prev_st["startMs"]) / 1000.0
                mx = 0.5 * (prev_st["x"] + ax)
                mz = 0.5 * (prev_st["z"] + az)
                mkind, mlabel, mdetail = _classify_stop_from_map(
                    floor, sub, mx, mz, new_dur, loot_items, tactical_features, pulled_switches
                )
                prev_st["endMs"] = cluster[-1].t_ms
                prev_st["durationSec"] = round(new_dur, 1)
                prev_st["pathLength"] = round(prev_st["pathLength"] + path_len, 1)
                prev_st["x"] = round(mx, 3)
                prev_st["z"] = round(mz, 3)
                prev_st["kind"] = mkind
                prev_st["label"] = mlabel
                prev_st["detail"] = mdetail
            else:
                stop_counter[0] += 1
                stops.append(
                    {
                        "id": f"stop-{stop_counter[0]:02d}",
                        "kind": kind,
                        "label": label,
                        "detail": detail,
                        "floor": floor,
                        "sublayerId": sub,
                        "surfaceId": asurf,
                        "x": round(ax, 3),
                        "y": round(ay, 3),
                        "z": round(az, 3),
                        "startMs": cluster[0].t_ms,
                        "endMs": cluster[-1].t_ms,
                        "durationSec": round(dur_sec, 1),
                        "pathLength": round(path_len, 1),
                        "radius": round(max_r, 1),
                    }
                )
            if not merged or math.hypot(cluster[0].x - merged[-1].x, cluster[0].z - merged[-1].z) > 2.5:
                merged.append(cluster[0])
            merged.append(
                RawPoint(
                    seq=cluster[len(cluster) // 2].seq,
                    t_ms=(cluster[0].t_ms + cluster[-1].t_ms) // 2,
                    floor=floor,
                    sublayer_id=sub,
                    surface_id=asurf,
                    x=ax,
                    y=ay,
                    z=az,
                    confidence=1.0,
                )
            )
            if math.hypot(cluster[-1].x - ax, cluster[-1].z - az) > 3.5:
                merged.append(cluster[-1])
            i = j
        else:
            merged.append(seg_pts[i])
            i += 1

    return merged, stops


def _find_connecting_link(
    index: MapWorldIndex,
    a: RawPoint,
    b: RawPoint,
    max_dist: float = 36.0,
) -> dict[str, Any] | None:
    """Find the verified link connecting sublayer A -> sublayer B closest to (a, b)."""
    best: tuple[float, dict[str, Any]] | None = None
    for lk in index.verified_links:
        for side_from, side_to in (("from", "to"), ("to", "from")):
            if lk.get("direction") == "one_way" and side_from == "to":
                continue
            ef, et = lk[side_from], lk[side_to]
            if ef["sublayerId"] != a.sublayer_id or et["sublayerId"] != b.sublayer_id:
                continue
            af = ef.get("walkableAnchor") or ef["position"]
            at = et.get("walkableAnchor") or et["position"]
            df = math.hypot(a.x - float(af["x"]), a.z - float(af["z"]))
            dt = math.hypot(b.x - float(at["x"]), b.z - float(at["z"]))
            score = df + dt
            if df <= max_dist and dt <= max_dist and (best is None or score < best[0]):
                best = (
                    score,
                    {
                        "linkId": str(lk["id"]),
                        "name": str(lk.get("name", lk["id"])),
                        "kind": str(lk.get("kind", "elevator")),
                        "fromFloor": int(ef["floor"]),
                        "fromSublayerId": str(ef["sublayerId"]),
                        "fromPos": {
                            "x": round(float(af["x"]), 3),
                            "y": round(float(af["y"]), 3),
                            "z": round(float(af["z"]), 3),
                        },
                        "toFloor": int(et["floor"]),
                        "toSublayerId": str(et["sublayerId"]),
                        "toPos": {
                            "x": round(float(at["x"]), 3),
                            "y": round(float(at["y"]), 3),
                            "z": round(float(at["z"]), 3),
                        },
                        "tMs": (a.t_ms + b.t_ms) // 2,
                    },
                )
    return best[1] if best is not None else None


def _smooth_and_resolve_polyline(
    pts: list[RawPoint],
    router: WalkableGridRouter,
    index: MapWorldIndex,
    rdp_eps: float = 0.9,
) -> list[dict[str, Any]]:
    """Bridge same-sublayer gaps via walkable A*, simplify via RDP, light corner smooth, and resolve Y."""
    if not pts:
        return []
    sub = pts[0].sublayer_id
    floor = pts[0].floor

    # Step 1: Densify gaps (>3.5u) with walkable A* so missing corridors (chests/doors/cuts) are healed cleanly
    expanded: list[tuple[float, float, int, float, str, bool]] = [
        (pts[0].x, pts[0].z, pts[0].t_ms, pts[0].y, pts[0].surface_id, False)
    ]
    for i in range(1, len(pts)):
        prev = pts[i - 1]
        cur = pts[i]
        d = math.hypot(cur.x - prev.x, cur.z - prev.z)
        if d < 0.25:
            continue
        if 3.2 < d <= 120.0:
            path = router.find_path(sub, (prev.x, prev.z), (cur.x, cur.z))
            if path and len(path) >= 2:
                # Subdivide long A* legs slightly so slope heights interpolate smoothly
                n_legs = len(path) - 1
                for k in range(1, len(path)):
                    wx, wz = path[k]
                    frac = k / float(n_legs)
                    tm = int(round(prev.t_ms + (cur.t_ms - prev.t_ms) * frac))
                    is_br = k < len(path) - 1
                    expanded.append((wx, wz, tm, cur.y, cur.surface_id, is_br))
                continue
        expanded.append((cur.x, cur.z, cur.t_ms, cur.y, cur.surface_id, False))

    if len(expanded) == 1:
        x, z, tm, y, surf, _ = expanded[0]
        return [
            {
                "floor": floor,
                "sublayerId": sub,
                "surfaceId": surf,
                "x": round(x, 3),
                "y": round(y, 3),
                "z": round(z, 3),
                "tMs": tm,
            }
        ]

    # Step 2: RDP simplification (keeps corridor bends crisp, kills micro-jitter)
    xz_list = [(p[0], p[1]) for p in expanded]
    keep_idx = _rdp_indices(xz_list, rdp_eps)
    simp = [expanded[k] for k in keep_idx]

    # Step 3: One gentle Chaikin-style corner softening pass, accepted ONLY if still walkable
    # and NEVER pulling back sharp dead-end U-turn tips (dot < -0.25, e.g. power switches / dead-end chests).
    if len(simp) >= 3:
        smoothed = [simp[0]]
        for k in range(1, len(simp) - 1):
            ax, az = simp[k - 1][0], simp[k - 1][1]
            bx, bz = simp[k][0], simp[k][1]
            cx, cz = simp[k + 1][0], simp[k + 1][1]
            v1x, v1z = bx - ax, bz - az
            v2x, v2z = cx - bx, cz - bz
            l1, l2 = math.hypot(v1x, v1z), math.hypot(v2x, v2z)
            is_uturn = l1 > 1e-4 and l2 > 1e-4 and ((v1x * v2x + v1z * v2z) / (l1 * l2)) < -0.25
            if is_uturn:
                smoothed.append(simp[k])
                continue
            mx = 0.2 * ax + 0.6 * bx + 0.2 * cx
            mz = 0.2 * az + 0.6 * bz + 0.2 * cz
            if router.is_segment_walkable(sub, (smoothed[-1][0], smoothed[-1][1]), (mx, mz)) and router.is_segment_walkable(
                sub, (mx, mz), (cx, cz)
            ):
                smoothed.append((mx, mz, simp[k][2], simp[k][3], simp[k][4], simp[k][5]))
            else:
                smoothed.append(simp[k])
        smoothed.append(simp[-1])
        simp = smoothed

    # Step 4: Subdivide long straight legs (>10u) so 3D ribbon conforms tightly to sloped surfaces
    final_pts: list[dict[str, Any]] = []
    prev_y: float | None = simp[0][3]
    for k, (x, z, tm, fallback_y, fallback_surf, _) in enumerate(simp):
        if k > 0:
            px, pz, ptm = simp[k - 1][0], simp[k - 1][1], simp[k - 1][2]
            seg_d = math.hypot(x - px, z - pz)
            if seg_d > 10.0:
                n_sub = int(math.ceil(seg_d / 7.5))
                for s in range(1, n_sub):
                    f = s / float(n_sub)
                    ix = px + (x - px) * f
                    iz = pz + (z - pz) * f
                    it = int(round(ptm + (tm - ptm) * f))
                    hit = index.resolve_surface(floor, sub, ix, iz, prev_y=prev_y, snap_tolerance=2.0)
                    iy = hit.y if hit is not None else (prev_y if prev_y is not None else fallback_y)
                    isurf = hit.surface_id if hit is not None else fallback_surf
                    prev_y = iy
                    final_pts.append(
                        {
                            "floor": floor,
                            "sublayerId": sub,
                            "surfaceId": isurf,
                            "x": round(ix, 3),
                            "y": round(iy, 3),
                            "z": round(iz, 3),
                            "tMs": it,
                        }
                    )

        hit = index.resolve_surface(floor, sub, x, z, prev_y=prev_y, snap_tolerance=2.5)
        ry = hit.y if hit is not None else fallback_y
        rsurf = hit.surface_id if hit is not None else fallback_surf
        prev_y = ry
        final_pts.append(
            {
                "floor": floor,
                "sublayerId": sub,
                "surfaceId": rsurf,
                "x": round(x, 3),
                "y": round(ry, 3),
                "z": round(z, 3),
                "tMs": tm,
            }
        )
    return final_pts


def _raw_points_to_live_segments(pts: list[RawPoint]) -> list[list[dict[str, Any]]]:
    """Convert untouched live tail points into minimal segments (splitting only on sublayer change or >18u gap)."""
    if not pts:
        return []
    segs: list[list[dict[str, Any]]] = []
    cur: list[dict[str, Any]] = []
    prev: RawPoint | None = None
    for p in pts:
        d = math.hypot(p.x - prev.x, p.z - prev.z) if prev and prev.sublayer_id == p.sublayer_id else 0.0
        if prev is not None and (p.sublayer_id != prev.sublayer_id or d > 18.0):
            if cur:
                segs.append(cur)
            cur = []
        if not cur or math.hypot(p.x - cur[-1]["x"], p.z - cur[-1]["z"]) >= 0.18:
            cur.append(
                {
                    "floor": p.floor,
                    "sublayerId": p.sublayer_id,
                    "surfaceId": p.surface_id,
                    "x": round(p.x, 3),
                    "y": round(p.y, 3),
                    "z": round(p.z, 3),
                    "tMs": p.t_ms,
                }
            )
        prev = p
    if cur:
        segs.append(cur)
    return segs


class RouteOptimizer:
    """Stateful helper holding cached walkable A* grids for fast rolling & final route optimization."""

    def __init__(self, index: MapWorldIndex):
        self.index = index
        self.router = WalkableGridRouter(index, downsample=2)
        feats_path = index.repo_root / "maps" / "blackwater" / index.map_version / "features.json"
        if feats_path.exists():
            fdoc = json.loads(feats_path.read_text(encoding="utf-8"))
            self.loot_items: list[dict[str, Any]] = list(fdoc.get("lootItems", []))
            self.tactical_features: list[dict[str, Any]] = list(fdoc.get("tacticalFeatures", []))
        else:
            self.loot_items = []
            self.tactical_features = []

    def optimize_events(
        self,
        events: list[dict[str, Any]],
        mode: str = "final",  # "rolling" | "final"
        settle_sec: float = 5.0,
        settle_dist: float = 14.0,
    ) -> dict[str, Any]:
        raw_pts = _extract_raw_points(events)
        if not raw_pts:
            return {
                "mode": mode,
                "settledSegments": [],
                "liveSegments": [],
                "stops": [],
                "transitions": [],
                "stats": {
                    "rawPoints": 0,
                    "settledPoints": 0,
                    "durationSec": 0.0,
                    "floors": [],
                    "stopCount": 0,
                    "transitionCount": 0,
                },
            }

        if mode == "rolling":
            split_idx = _compute_settled_split_index(raw_pts, settle_sec=settle_sec, settle_dist=settle_dist)
            settled_raw = raw_pts[:split_idx]
            # Include 1 overlap point in live tail so settled -> live connects cleanly on same sublayer
            live_raw = raw_pts[max(0, split_idx - 1) :] if split_idx > 0 else raw_pts
        else:
            settled_raw = raw_pts
            live_raw = []

        cleaned = _suppress_glitches(settled_raw)

        # Split cleaned settled points into same-sublayer chunks
        sub_chunks: list[list[RawPoint]] = []
        for p in cleaned:
            if not sub_chunks or sub_chunks[-1][0].sublayer_id != p.sublayer_id:
                sub_chunks.append([p])
            else:
                sub_chunks[-1].append(p)

        settled_segments: list[list[dict[str, Any]]] = []
        all_stops: list[dict[str, Any]] = []
        transitions: list[dict[str, Any]] = []
        stop_counter = [0]
        pulled_switches: set[str] = set()

        for idx_c, chunk in enumerate(sub_chunks):
            next_link: dict[str, Any] | None = None
            if idx_c + 1 < len(sub_chunks):
                nxt_first = sub_chunks[idx_c + 1][0]
                next_link = _find_connecting_link(self.index, chunk[-1], nxt_first, max_dist=48.0)
                # Handle non-link in-game doorway / fade-to-black portal transitions (e.g., 2f-upper -> 2f-vip)
                if next_link is None:
                    d_bound = math.hypot(nxt_first.x - chunk[-1].x, nxt_first.z - chunk[-1].z)
                    if d_bound > 18.0 or nxt_first.floor != chunk[-1].floor:
                        pname = "进入顶层专用梯厅" if nxt_first.sublayer_id == "2f-vip" else "区域通道切换"
                        next_link = {
                            "linkId": f"portal-{chunk[-1].sublayer_id}-to-{nxt_first.sublayer_id}",
                            "name": pname,
                            "kind": "portal",
                            "fromFloor": chunk[-1].floor,
                            "fromSublayerId": chunk[-1].sublayer_id,
                            "fromPos": {"x": round(chunk[-1].x, 3), "y": round(chunk[-1].y, 3), "z": round(chunk[-1].z, 3)},
                            "toFloor": nxt_first.floor,
                            "toSublayerId": nxt_first.sublayer_id,
                            "toPos": {"x": round(nxt_first.x, 3), "y": round(nxt_first.y, 3), "z": round(nxt_first.z, 3)},
                            "tMs": (chunk[-1].t_ms + nxt_first.t_ms) // 2,
                        }

            prev_link: dict[str, Any] | None = (
                transitions[-1] if transitions and transitions[-1].get("_chunkIdx") == idx_c - 1 else None
            )

            merged_chunk, stops = _detect_and_merge_stays(
                chunk, self.index, stop_counter, self.loot_items, self.tactical_features, pulled_switches
            )
            all_stops.extend(stops)

            # Always anchor incoming & outgoing elevator endpoints (up to 48u) so A* bridges the entire exit hallway
            # with zero teleport jumps!
            if prev_link is not None and prev_link.get("kind") != "portal":
                tp = prev_link["toPos"]
                d_in = math.hypot(merged_chunk[0].x - tp["x"], merged_chunk[0].z - tp["z"])
                if 0.6 < d_in <= 48.0:
                    merged_chunk.insert(
                        0,
                        RawPoint(
                            seq=merged_chunk[0].seq,
                            t_ms=max(0, merged_chunk[0].t_ms - 400),
                            floor=prev_link["toFloor"],
                            sublayer_id=prev_link["toSublayerId"],
                            surface_id=merged_chunk[0].surface_id,
                            x=tp["x"],
                            y=tp["y"],
                            z=tp["z"],
                            confidence=1.0,
                        ),
                    )
            if next_link is not None:
                if next_link.get("kind") != "portal":
                    fp = next_link["fromPos"]
                    d_out = math.hypot(merged_chunk[-1].x - fp["x"], merged_chunk[-1].z - fp["z"])
                    if 0.6 < d_out <= 48.0:
                        merged_chunk.append(
                            RawPoint(
                                seq=merged_chunk[-1].seq,
                                t_ms=merged_chunk[-1].t_ms + 400,
                                floor=next_link["fromFloor"],
                                sublayer_id=next_link["fromSublayerId"],
                                surface_id=merged_chunk[-1].surface_id,
                                x=fp["x"],
                                y=fp["y"],
                                z=fp["z"],
                                confidence=1.0,
                            ),
                        )
                next_link["_chunkIdx"] = idx_c
                transitions.append(next_link)
            elif idx_c + 1 < len(sub_chunks):
                # Same-floor adjacent sublayer ramp boundary (e.g. 1f-hub-upper -> 1f-hub-mid):
                # bridge smoothly to the ramp handoff point so the 3D ribbon has zero visual break.
                nxt_first = sub_chunks[idx_c + 1][0]
                if nxt_first.floor == merged_chunk[-1].floor and math.hypot(
                    nxt_first.x - merged_chunk[-1].x, nxt_first.z - merged_chunk[-1].z
                ) <= 16.0:
                    merged_chunk.append(
                        RawPoint(
                            seq=merged_chunk[-1].seq,
                            t_ms=(merged_chunk[-1].t_ms + nxt_first.t_ms) // 2,
                            floor=merged_chunk[-1].floor,
                            sublayer_id=merged_chunk[-1].sublayer_id,
                            surface_id=merged_chunk[-1].surface_id,
                            x=nxt_first.x,
                            y=nxt_first.y,
                            z=nxt_first.z,
                            confidence=1.0,
                        )
                    )

            poly = _smooth_and_resolve_polyline(merged_chunk, self.router, self.index)
            if poly:
                settled_segments.append(poly)

        # Strip internal helper key
        for tr in transitions:
            tr.pop("_chunkIdx", None)

        live_segments = _raw_points_to_live_segments(live_raw)
        floors = sorted({p.floor for p in raw_pts})
        dur_sec = max(0.0, (raw_pts[-1].t_ms - raw_pts[0].t_ms) / 1000.0)
        settled_pt_count = sum(len(s) for s in settled_segments)

        return {
            "mode": mode,
            "settledSegments": settled_segments,
            "liveSegments": live_segments,
            "stops": all_stops,
            "transitions": transitions,
            "stats": {
                "rawPoints": len(raw_pts),
                "settledPoints": settled_pt_count,
                "durationSec": round(dur_sec, 1),
                "floors": floors,
                "stopCount": len(all_stops),
                "transitionCount": len(transitions),
            },
        }

    def build_saved_route_doc(
        self,
        events: list[dict[str, Any]],
        title: str,
        description: str,
        route_id: str | None = None,
        source_label: str = "live",
    ) -> dict[str, Any]:
        """Distill a completed run into a standalone reviewable SavedRoute JSON document."""
        opt = self.optimize_events(events, mode="final")
        now_ts = int(time.time())
        rid = route_id or f"route-{now_ts}"
        segs = opt["settledSegments"]
        start_pt = segs[0][0] if segs and segs[0] else None
        end_pt = segs[-1][-1] if segs and segs[-1] else None

        # Build concise human-readable chapter/step timeline (start -> stops & elevators -> end)
        timeline: list[dict[str, Any]] = []
        if start_pt:
            timeline.append(
                {
                    "kind": "start",
                    "label": f"起点 · {SUBLAYER_NAMES_ZH.get(start_pt['sublayerId'], start_pt['sublayerId'])}",
                    "floor": start_pt["floor"],
                    "sublayerId": start_pt["sublayerId"],
                    "x": start_pt["x"],
                    "y": start_pt["y"],
                    "z": start_pt["z"],
                    "tMs": start_pt["tMs"],
                }
            )
        mid_events: list[dict[str, Any]] = []
        for st in opt["stops"]:
            mid_events.append(
                {
                    "kind": st["kind"],
                    "id": st["id"],
                    "label": st["label"],
                    "floor": st["floor"],
                    "sublayerId": st["sublayerId"],
                    "x": st["x"],
                    "y": st["y"],
                    "z": st["z"],
                    "tMs": st["startMs"],
                    "durationSec": st["durationSec"],
                }
            )
        for tr in opt["transitions"]:
            mid_events.append(
                {
                    "kind": "transition",
                    "linkId": tr["linkId"],
                    "label": f"{tr['name']} ({tr['fromFloor']}F→{tr['toFloor']}F)"
                    if tr["fromFloor"] != tr["toFloor"]
                    else f"{tr['name']} ({SUBLAYER_NAMES_ZH.get(tr['toSublayerId'], tr['toSublayerId'])})",
                    "floor": tr["fromFloor"],
                    "sublayerId": tr["fromSublayerId"],
                    "toFloor": tr["toFloor"],
                    "toSublayerId": tr["toSublayerId"],
                    "x": tr["fromPos"]["x"],
                    "y": tr["fromPos"]["y"],
                    "z": tr["fromPos"]["z"],
                    "tMs": tr["tMs"],
                }
            )
        mid_events.sort(key=lambda item: item["tMs"])
        timeline.extend(mid_events)
        if end_pt:
            timeline.append(
                {
                    "kind": "end",
                    "label": f"终点 · {SUBLAYER_NAMES_ZH.get(end_pt['sublayerId'], end_pt['sublayerId'])}",
                    "floor": end_pt["floor"],
                    "sublayerId": end_pt["sublayerId"],
                    "x": end_pt["x"],
                    "y": end_pt["y"],
                    "z": end_pt["z"],
                    "tMs": end_pt["tMs"],
                }
            )

        return {
            "schemaVersion": "1.0.0",
            "id": rid,
            "mapId": "blackwater",
            "mapVersion": self.index.map_version,
            "title": title.strip() or "黑水基地跑图路线",
            "description": description.strip(),
            "source": source_label,
            "createdAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now_ts)),
            "stats": opt["stats"],
            "segments": segs,
            "stops": opt["stops"],
            "transitions": opt["transitions"],
            "timeline": timeline,
        }
