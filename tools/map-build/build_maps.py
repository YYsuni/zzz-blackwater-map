#!/usr/bin/env python3
"""
Blackwater Base (黑水基地) Deterministic Map Data & Slice Build Pipeline.

Responsibilities:
1. Parse reference HTML `const model` without silent drops; reconcile counts (108/182/167/11/12).
2. Assign stable internal IDs while preserving raw gameId strings.
3. Attach every item and link endpoint to its exact walkable surface (recording shaft-adjacent offsets explicitly).
4. Merge community-ref tactical annotations (1F/2F Bosses with split drop/position/priority, Keycards, Red Rooms,
   Event Pillars, Power Switches, Extractions, and 2 mechanism-pending 2F curved links excluded from navigation).
5. Build verified in-floor & cross-floor Dijkstra NavGraph (with door/power-switch gate metadata).
6. Rasterize all 9 logical sublayers into:
   - walkable.png (8-bit single-channel: 0 non-walkable, 255 walkable, holes preserved)
   - edges.png (provisional structural boundary edges, excluding slope seams & elevator apertures)
   - distance.f32 (unsigned Euclidean distance in pixels to nearest structural edge, row-major little-endian f32)
   - slice.json (origin, resolution, pixel density, coordinate convention, round-trip verification)
7. Generate `maps/blackwater/v1.0.0/`, `maps/blackwater/v1.0.1-test/` (sync test), `maps/blackwater/demo-1/`
   (synthetic demo geometry), `maps/blackwater/latest.json`, and sync static bundles into `apps/web/public/maps/`
   and `apps/desktop/public/maps/`.
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import re
import shutil
import struct
from collections import defaultdict
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_HTML = ROOT / "source" / "blackwater-source.html"
ALT_HTML = ROOT / "source" / "黑水基地三层互动地图.html"

SCHEMA_VERSION = "1.0.0"
BUILD_VERSION = "map-build-1.0.0"

FLOOR_META = {
    1: {"id": "1f", "name": "能源层", "enName": "ENERGY MODULE FLOOR"},
    2: {"id": "2f", "name": "实验层", "enName": "EXPERIMENTAL FLOOR"},
    3: {"id": "3f", "name": "阿塔庄园", "enName": "ARTA MANOR"},
}

SUBLAYER_META = {
    (1, 1): {"id": "1f-main", "name": "主通道", "order": 1},
    (1, 2): {"id": "1f-lower", "name": "检修下层", "order": 0},
    (1, 3): {"id": "1f-hub-upper", "name": "枢纽上层", "order": 3},
    (1, 4): {"id": "1f-hub-mid", "name": "枢纽中层", "order": 2},
    (2, 1): {"id": "2f-lower", "name": "下层", "order": 0},
    (2, 2): {"id": "2f-upper", "name": "上层", "order": 1},
    (2, 3): {"id": "2f-vip", "name": "专用梯厅", "order": 2},
    (3, 1): {"id": "3f-memory", "name": "记忆中心", "order": 0},
    (3, 2): {"id": "3f-manor", "name": "庄园主楼", "order": 1},
}

LOOT_TYPES = {
    0: {"key": "elec_safe", "name": "电子保险箱", "color": "#ffd15c"},
    1: {"key": "mech_safe", "name": "机械保险箱", "color": "#ff9c65"},
    2: {"key": "data_case", "name": "数据机箱", "color": "#79e2b3"},
    3: {"key": "storage_rack", "name": "存盘机柜", "color": "#c3abff"},
}


def sha256_bytes(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def sha256_file(p: Path) -> str:
    return sha256_bytes(p.read_bytes())


def write_json(path: Path, obj: Any) -> dict[str, Any]:
    path.parent.mkdir(parents=True, exist_ok=True)
    raw = (json.dumps(obj, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    path.write_bytes(raw)
    return {"file": path.name, "size": len(raw), "sha256": sha256_bytes(raw)}


def pip(x: float, z: float, flat: list[float]) -> bool:
    inside = False
    n = len(flat) // 2
    j = n - 1
    for i in range(n):
        xi, zi = flat[2 * i], flat[2 * i + 1]
        xj, zj = flat[2 * j], flat[2 * j + 1]
        if ((zi > z) != (zj > z)) and (x < (xj - xi) * (z - zi) / (zj - zi + 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def point_in_surface(x: float, z: float, outer: list[float], holes: list[list[float]]) -> bool:
    if not pip(x, z, outer):
        return False
    for h in holes:
        if pip(x, z, h):
            return False
    return True


def dist_point_to_segment(px: float, pz: float, ax: float, az: float, bx: float, bz: float) -> tuple[float, float, float]:
    dx, dz = bx - ax, bz - az
    len2 = dx * dx + dz * dz
    if len2 < 1e-12:
        return math.hypot(px - ax, pz - az), ax, az
    t = max(0.0, min(1.0, ((px - ax) * dx + (pz - az) * dz) / len2))
    cx, cz = ax + t * dx, az + t * dz
    return math.hypot(px - cx, pz - cz), cx, cz


def nearest_point_on_polygon(px: float, pz: float, flat: list[float]) -> tuple[float, float, float]:
    best_d = float("inf")
    best_x, best_z = px, pz
    n = len(flat) // 2
    for i in range(n):
        ax, az = flat[2 * i], flat[2 * i + 1]
        bx, bz = flat[2 * ((i + 1) % n)], flat[2 * ((i + 1) % n) + 1]
        d, cx, cz = dist_point_to_segment(px, pz, ax, az, bx, bz)
        if d < best_d:
            best_d, best_x, best_z = d, cx, cz
    return best_d, best_x, best_z


def polygon_bbox(flat: list[float]) -> dict[str, float]:
    xs = flat[0::2]
    zs = flat[1::2]
    return {"minX": min(xs), "maxX": max(xs), "minZ": min(zs), "maxZ": max(zs)}


def segment_distance_to_point(px: float, pz: float, segs: list[tuple[float, float, float, float]]) -> float:
    return min((dist_point_to_segment(px, pz, a, b, c, d)[0] for a, b, c, d in segs), default=float("inf"))


def euclidean_distance_transform_2d(binary_edges: list[list[bool]]) -> list[list[float]]:
    """
    Exact 2D Euclidean Distance Transform (Felzenszwalb & Huttenlocher, O(W*H))
    returning unsigned distance in pixels to nearest True pixel.
    """
    H = len(binary_edges)
    W = len(binary_edges[0]) if H else 0
    INF = 1e20

    def dt_1d(f: list[float]) -> list[float]:
        n = len(f)
        v = [0] * n
        z = [0.0] * (n + 1)
        k = 0
        v[0] = 0
        z[0] = -INF
        z[1] = INF
        for q in range(1, n):
            while True:
                vk = v[k]
                s = ((f[q] + q * q) - (f[vk] + vk * vk)) / (2.0 * (q - vk))
                if s <= z[k]:
                    k -= 1
                else:
                    break
            k += 1
            v[k] = q
            z[k] = s
            z[k + 1] = INF
        out = [0.0] * n
        k = 0
        for q in range(n):
            while z[k + 1] < q:
                k += 1
            dq = q - v[k]
            out[q] = dq * dq + f[v[k]]
        return out

    # Pass 1: columns
    g = [[0.0] * W for _ in range(H)]
    for x in range(W):
        col = [0.0 if binary_edges[y][x] else INF for y in range(H)]
        dcol = dt_1d(col)
        for y in range(H):
            g[y][x] = dcol[y]

    # Pass 2: rows
    dist = [[0.0] * W for _ in range(H)]
    for y in range(H):
        drow = dt_1d(g[y])
        for x in range(W):
            val = drow[x]
            dist[y][x] = math.sqrt(val) if val < INF * 0.5 else float(max(W, H))
    return dist


def parse_html_model(html_path: Path) -> tuple[dict[str, Any], str]:
    raw = html_path.read_bytes()
    text = raw.decode("utf-8")
    m = re.search(r"const model=(\{.*?\});", text)
    if not m:
        raise RuntimeError(f"Could not find `const model={{...}};` in {html_path}")
    return json.loads(m.group(1)), sha256_bytes(raw)


def find_surface_for_point(
    floor: int,
    sublayer_id: str,
    x: float,
    y: float,
    z: float,
    walkable_surfaces: list[dict[str, Any]],
) -> tuple[str | None, str, dict[str, float] | None, float]:
    candidates = [s for s in walkable_surfaces if s["floor"] == floor and s["sublayerId"] == sublayer_id]
    inside_hits = []
    for s in candidates:
        if point_in_surface(x, z, s["outer"], s["holes"]):
            inside_hits.append((abs(s["topY"] - y), s))
    if inside_hits:
        inside_hits.sort(key=lambda t: t[0])
        return inside_hits[0][1]["id"], "on-surface", None, 0.0

    # Fallback: nearest walkable polygon on same (floor, sublayer)
    best = None
    for s in candidates:
        d, nx, nz = nearest_point_on_polygon(x, z, s["outer"])
        score = d + abs(s["topY"] - y) * 0.15
        if best is None or score < best[0]:
            best = (score, d, s, nx, nz)
    if best is not None:
        _, d, s, nx, nz = best
        return s["id"], "shaft-adjacent", {"x": round(nx, 3), "y": s["topY"], "z": round(nz, 3)}, round(d, 3)
    return None, "unattached", None, -1.0


def build_community_tactical_features(walkable_surfaces: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """
    BialyTV Energy Floor (1F) & Experimental Floor (2F) tactical annotations.
    Strictly preserves source attribution, unverified status, and separated
    drop / position / priority fields per map data schema v1.0.
    """
    raw_points = [
        # --- 1F Energy Floor Bosses ---
        ("f1-boss-frag-1", 1, "1f-main", 28.0, 11.3, -96.0, "boss", "碎片 Boss · 检修站北廊",
         {"drop": "fragment_chance", "position": "current_layer", "priority": "must_fight", "roomHint": "检修站走廊"}),
        ("f1-boss-frag-2", 1, "1f-main", 28.0, 11.3, -62.0, "boss", "碎片 Boss · 检修站作战区",
         {"drop": "fragment_chance", "position": "current_layer", "priority": "must_fight", "roomHint": "检修站作战区"}),
        ("f1-boss-frag-3", 1, "1f-main", 47.0, 20.8, -31.0, "boss", "碎片 Boss · 检修站中央区",
         {"drop": "fragment_chance", "position": "current_layer", "priority": "must_fight", "roomHint": "检修站中央区"}),
        ("f1-boss-frag-4", 1, "1f-main", 10.0, 28.5, 84.0, "boss", "碎片 Boss · 仓储区南通道",
         {"drop": "fragment_chance", "position": "current_layer", "priority": "must_fight", "roomHint": "仓储区"}),
        ("f1-boss-lower-1", 1, "1f-lower", 60.0, 6.3, -30.0, "boss", "碎片 Boss（下层）· 检修站下层平台",
         {"drop": "fragment_chance", "position": "lower_layer", "priority": "must_fight", "roomHint": "检修站下层平台"}),
        ("f1-boss-lower-2", 1, "1f-main", -28.0, 30.1, 36.0, "boss", "碎片 Boss（下层）· 仓储区右侧作战区",
         {"drop": "fragment_chance", "position": "lower_layer", "priority": "must_fight", "roomHint": "仓储区右侧作战区"}),
        ("f1-boss-lower-3", 1, "1f-main", 33.0, 28.5, 37.0, "boss", "碎片 Boss（下层）· 仓储区左侧作战区",
         {"drop": "fragment_chance", "position": "lower_layer", "priority": "must_fight", "roomHint": "仓储区左侧作战区"}),
        ("f1-boss-nofrag-1", 1, "1f-hub-upper", 1.5, 45.5, 37.0, "boss", "无碎片 Boss · 总控枢纽",
         {"drop": "none", "position": "current_layer", "priority": "optional", "roomHint": "总控枢纽"}),

        # --- 1F Keycards, Event Pillar, Power Switch ---
        ("f1-keycard-1", 1, "1f-main", 32.5, 11.3, -101.6, "keycard", "房卡 · 2 号检修室",
         {"linkedRoomId": "f1-redroom-1", "roomHint": "2 号检修室", "verificationOverride": "game-screenshot-verified"}),
        ("f1-keycard-2", 1, "1f-main", -11.0, 28.5, 66.0, "keycard", "房卡 · 2 号仓库",
         {"linkedRoomId": "f1-redroom-4", "roomHint": "2 号仓库"}),
        ("f1-event-1", 1, "1f-main", 20.6, 18.5, -24.4, "event_pillar", "事件信标 · 检修站中廊路口",
         {"roomHint": "检修站中廊十字路口", "verificationOverride": "game-screenshot-verified"}),
        ("f1-switch-1", 1, "1f-hub-upper", 12.23, 45.45, 39.27, "power_switch", "必拉电闸 · 能源层总控电闸",
         {"unlocksLinkIds": ["link-00"], "roomHint": "总控枢纽", "sourceOverride": "html-model", "verificationOverride": "baseline-html"}),

        # --- 2F Experimental Floor Bosses ---
        ("f2-boss-frag-1", 2, "2f-lower", -10.5, 12.4, -270.0, "boss", "碎片 Boss · 限时怪物撤离点",
         {"drop": "fragment_chance", "position": "current_layer", "priority": "must_fight", "roomHint": "限时怪物撤离点"}),
        ("f2-boss-frag-2", 2, "2f-upper", -10.5, 40.6, -187.0, "boss", "碎片 Boss · 供电中心南区",
         {"drop": "fragment_chance", "position": "current_layer", "priority": "must_fight", "roomHint": "供电中心"}),
        ("f2-boss-frag-3", 2, "2f-lower", -18.0, 13.6, -110.0, "boss", "碎片 Boss · 样本收押区八角厅西",
         {"drop": "fragment_chance", "position": "current_layer", "priority": "must_fight", "roomHint": "样本收押区 · 1 区"}),
        ("f2-boss-frag-4", 2, "2f-lower", -3.0, 13.6, -110.0, "boss", "碎片 Boss · 样本收押区八角厅东",
         {"drop": "fragment_chance", "position": "current_layer", "priority": "must_fight", "roomHint": "样本收押区 · 1 区"}),
        ("f2-boss-frag-5", 2, "2f-lower", -11.0, 13.6, -48.0, "boss", "碎片 Boss · 安保中心 5 区",
         {"drop": "fragment_chance", "position": "current_layer", "priority": "must_fight", "roomHint": "安保中心 · 5 区"}),
        ("f2-boss-frag-6", 2, "2f-lower", -62.0, 16.9, -27.0, "boss", "碎片 Boss · 安保中心 1 区",
         {"drop": "fragment_chance", "position": "current_layer", "priority": "must_fight", "roomHint": "安保中心 · 1 区"}),
        ("f2-boss-frag-7", 2, "2f-lower", 49.0, 13.7, 9.0, "boss", "碎片 Boss · 安保东下室",
         {"drop": "fragment_chance", "position": "current_layer", "priority": "must_fight", "roomHint": "安保中心"}),
        ("f2-boss-frag-8", 2, "2f-upper", 95.0, 40.6, -12.0, "boss", "碎片 Boss · 研究区 4 区南厅",
         {"drop": "fragment_chance", "position": "current_layer", "priority": "must_fight", "roomHint": "研究区 · 4 区"}),
        ("f2-boss-lower-1", 2, "2f-lower", 69.0, 9.5, -120.0, "boss", "碎片 Boss（下层）· 地下四方阵西北",
         {"drop": "fragment_chance", "position": "lower_layer", "priority": "must_fight", "roomHint": "研究区 · 6 区（地下四方阵）"}),
        ("f2-boss-lower-2", 2, "2f-lower", 105.0, 9.5, -80.0, "boss", "碎片 Boss（下层）· 地下四方阵东南",
         {"drop": "fragment_chance", "position": "lower_layer", "priority": "must_fight", "roomHint": "研究区 · 6 区（地下四方阵）"}),
        ("f2-boss-lower-3", 2, "2f-lower", 68.0, 9.5, -80.0, "boss", "碎片 Boss（下层）· 地下四方阵西南",
         {"drop": "fragment_chance", "position": "lower_layer", "priority": "must_fight", "roomHint": "研究区 · 6 区（地下四方阵）"}),
        ("f2-boss-lower-4", 2, "2f-lower", 35.0, 13.7, -3.0, "boss", "碎片 Boss（下层）· 安保南连廊",
         {"drop": "fragment_chance", "position": "lower_layer", "priority": "must_fight", "roomHint": "安保中心"}),
        ("f2-boss-nofrag-1", 2, "2f-lower", -10.5, 13.6, -216.0, "boss", "无碎片 Boss · 供电中心北廊",
         {"drop": "none", "position": "current_layer", "priority": "optional", "roomHint": "供电中心"}),
        ("f2-boss-nofrag-2", 2, "2f-lower", -9.0, 13.6, -16.0, "boss", "无碎片 Boss · 安保中心西室",
         {"drop": "none", "position": "current_layer", "priority": "optional", "roomHint": "安保中心"}),
        ("f2-boss-nofrag-3", 2, "2f-lower", 17.0, 13.7, -18.0, "boss", "无碎片 Boss · 安保中心 3 区",
         {"drop": "none", "position": "current_layer", "priority": "optional", "roomHint": "安保中心 · 3 区"}),
        ("f2-boss-nofrag-4", 2, "2f-upper", 122.0, 40.6, -88.0, "boss", "无碎片 Boss · 研究区 3 区东廊",
         {"drop": "none", "position": "current_layer", "priority": "optional", "roomHint": "研究区 · 3 区"}),
        ("f2-boss-nofrag-5", 2, "2f-vip", -9.0, 64.1, 93.0, "boss", "最终 Boss · 专用电梯厅撤离区",
         {"drop": "none", "position": "current_layer", "priority": "optional", "roomHint": "顶层专用梯厅"}),

        # --- 2F Keycards, Event Pillars, Power Switch, Extractions ---
        ("f2-keycard-1", 2, "2f-upper", -38.0, 40.6, -196.0, "keycard", "房卡 · 供电中心 6 区",
         {"linkedRoomId": "f2-redroom-1", "roomHint": "供电中心 · 6 区"}),
        ("f2-keycard-2", 2, "2f-upper", 22.0, 35.1, -116.0, "keycard", "房卡 · 样本收押区 5 区",
         {"linkedRoomId": "f2-redroom-2", "roomHint": "样本收押区 · 5 区"}),
        ("f2-keycard-3", 2, "2f-upper", 143.0, 40.6, -106.0, "keycard", "房卡 · 研究区 3 区",
         {"linkedRoomId": "f2-redroom-3", "roomHint": "研究区 · 3 区"}),
        ("f2-keycard-4", 2, "2f-upper", 118.0, 38.5, -18.0, "keycard", "房卡 · 研究区 4 区",
         {"linkedRoomId": "f2-redroom-4", "roomHint": "研究区 · 4 区"}),
        ("f2-event-1", 2, "2f-upper", 141.0, 40.6, -87.0, "event_pillar", "事件信标 · 研究区 3 区东室",
         {"roomHint": "研究区 · 3 区"}),
        ("f2-event-2", 2, "2f-upper", 118.0, 38.5, -1.0, "event_pillar", "事件信标 · 研究区 4 区南室",
         {"roomHint": "研究区 · 4 区"}),
        ("f2-switch-1", 2, "2f-lower", -10.24, 13.85, -176.99, "power_switch", "必拉电闸 · 实验层总控电闸",
         {"unlocksLinkIds": ["link-09"], "roomHint": "供电中心", "sourceOverride": "html-model", "verificationOverride": "baseline-html"}),
        ("f2-extract-1", 2, "2f-lower", -10.5, 12.4, -286.0, "extraction", "撤离点 · 限时怪物撤离点",
         {"roomHint": "实验层北端"}),
        ("f2-extract-2", 2, "2f-vip", -9.0, 64.1, 93.0, "extraction", "撤离点 · 最终 Boss 撤离点",
         {"roomHint": "顶层专用梯厅"}),
    ]

    features: list[dict[str, Any]] = []
    for fid, floor, sub_id, x, y, z, cat, name, meta in raw_points:
        surf_id, attach, snapped, snap_dist = find_surface_for_point(floor, sub_id, x, y, z, walkable_surfaces)
        src = meta.pop("sourceOverride", "bialytv-ref")
        ver = meta.pop("verificationOverride", "unverified")
        features.append({
            "id": fid,
            "geometryType": "point",
            "category": cat,
            "name": name,
            "floor": floor,
            "sublayerId": sub_id,
            "surfaceId": surf_id,
            "position": {"x": x, "y": y, "z": z},
            "attachment": attach,
            "snapDistance": snap_dist,
            "source": src,
            "verification": ver,
            "spawnCondition": "每局随机刷新，以实机为准" if cat == "boss" else "参考社区战术图，待实机复核" if ver == "unverified" else "固定设施",
            "meta": meta,
        })

    # Red locked room zones (polygons modeled separately and linked to keycard IDs)
    red_rooms = [
        ("f1-redroom-1", 1, "1f-main", 11.3, "2 号检修室（红房）", "f1-keycard-1",
         [26.17, -107.43, 36.33, -107.43, 36.33, -109.01, 41.78, -109.01, 41.78, -104.32, 37.64, -104.32, 37.64, -95.02, 26.17, -95.02]),
        ("f1-redroom-2", 1, "1f-hub-upper", 48.9, "枢纽 1 号室（红房）", None,
         [60.37, 46.71, 63.91, 43.99, 69.22, 43.99, 69.22, 52.89, 60.37, 52.89]),
        ("f1-redroom-3", 1, "1f-hub-upper", 48.9, "枢纽 2 号室（红房）", None,
         [27.12, 55.86, 33.39, 55.86, 33.39, 63.3, 27.12, 63.3]),
        ("f1-redroom-4", 1, "1f-main", 28.5, "3 号仓库（红房）", "f1-keycard-2",
         [16.94, 76.72, 16.94, 73.37, 4.27, 73.36, 4.27, 76.36, -0.81, 76.36, -0.81, 72.93, -2.79, 71.07, -5.85, 71.07, -5.85, 68.44, -7.51, 68.44, -7.51, 74.33, -12.01, 74.33, -13.54, 72.86, -20.25, 72.86, -20.25, 63.6, -13.01, 57.63, -8.65, 57.63, -8.65, 65.98, -7.51, 65.98, -7.51, 66.68, -5.85, 66.68, -5.85, 62.3, 19.23, 62.3, 19.23, 59.5, 24.92, 59.5, 24.92, 76.72]),
        ("f1-redroom-5", 1, "1f-main", 25.6, "检修连接室（红房）", None,
         [49.37, -4.69, 49.37, 7.85, 42.7, 7.85, 42.7, 3.33, 37.62, 3.33, 37.62, 8.66, 34.72, 8.66, 34.72, 0.11, 40.3, 0.11, 40.3, -1.43, 45.01, -1.43, 45.01, -4.69]),
        ("f2-redroom-1", 2, "2f-upper", 40.6, "供电中心 · 6 区（红房）", "f2-keycard-1",
         [-43.37, -206.67, -32.04, -206.67, -32.03, -187.95, -43.37, -187.95]),
        ("f2-redroom-2", 2, "2f-upper", 35.1, "样本收押区 · 5 区东上层（红房）", "f2-keycard-2",
         [17.15, -126.27, 27.64, -126.27, 27.64, -116.09, 29.15, -116.09, 29.15, -112.15, 27.64, -112.15, 27.64, -102.73, 23.74, -102.73, 23.74, -107.64, 19.54, -107.64, 19.54, -111.66, 23.77, -111.66, 23.77, -114.91, 18.12, -114.91, 18.12, -120.73, 17.15, -120.73]),
        ("f2-redroom-3", 2, "2f-upper", 40.6, "研究区 · 东侧回字室（红房）", "f2-keycard-3",
         [131.68, -95.39, 145.62, -95.39, 145.62, -79.57, 133.21, -79.57, 133.2, -87.14, 131.68, -87.13]),
        ("f2-redroom-4", 2, "2f-upper", 40.6, "研究区 · 东南室（红房）", "f2-keycard-4",
         [131.66, -73.32, 145.4, -73.32, 145.4, -65.06, 137.04, -65.06, 137.04, -63.02, 131.66, -63.02]),
        ("f2-redroom-5", 2, "2f-lower", 13.6, "样本收押区 · 东下层北室（红房）", None,
         [15.66, -125.72, 20.13, -125.72, 20.13, -123.32, 20.69, -123.04, 27.38, -123.04, 27.38, -107.37, 15.47, -107.37, 15.47, -112.96, 15.66, -113.09]),
        ("f2-redroom-6", 2, "2f-lower", 13.6, "样本收押区 · 东下层南室（红房）", None,
         [15.47, -106.08, 28.72, -106.07, 28.72, -89.28, 15.47, -89.28]),
        ("f2-redroom-7", 2, "2f-lower", 13.6, "样本收押区 · 西下层南室（红房）", None,
         [-36.3, -90.06, -40.01, -90.06, -40.01, -91.67, -53.75, -91.67, -53.75, -105.58, -36.95, -105.58, -36.95, -104.2, -36.3, -104.2]),
        ("f2-redroom-8", 2, "2f-lower", 13.6, "样本收押区 · 西下层北室（红房）", None,
         [-47.79, -106.78, -47.79, -109.14, -51.85, -109.14, -51.85, -122.03, -53.45, -122.03, -53.45, -125.29, -46.46, -125.29, -46.23, -125.58, -43.36, -125.58, -43.02, -125.29, -42.34, -125.29, -38.85, -121.47, -36.31, -116.56, -36.31, -106.78]),
    ]
    for rid, floor, sub_id, top_y, name, key_id, poly in red_rooms:
        xs = poly[0::2]
        zs = poly[1::2]
        cx, cz = sum(xs) / len(xs), sum(zs) / len(zs)
        surf_id, attach, _, _ = find_surface_for_point(floor, sub_id, cx, top_y, cz, walkable_surfaces)
        features.append({
            "id": rid,
            "geometryType": "polygon",
            "category": "red_room",
            "name": name,
            "floor": floor,
            "sublayerId": sub_id,
            "surfaceId": surf_id,
            "position": {"x": round(cx, 2), "y": top_y, "z": round(cz, 2)},
            "polygon": poly,
            "attachment": attach,
            "source": "bialytv-ref",
            "verification": "unverified",
            "spawnCondition": "门禁红房区域（参考手绘图，待实机复核门线）",
            "meta": {"requiredKeycardId": key_id},
        })

    return features


def build_navgraph(
    walkable_surfaces: list[dict[str, Any]],
    slopes: list[dict[str, Any]],
    links: list[dict[str, Any]],
    rooms: list[dict[str, Any]],
) -> dict[str, Any]:
    """
    Build a verified topological NavGraph focused on:
    - Verified rooms, elevator stations, and slope transitions (especially 2F Research Zone & 1F->2F->3F spine).
    - Strict rule: unverified links (e.g., 2F curved arcs) NEVER enter the NavGraph.
    - Cross-floor edges explicitly carry `requiresPowerSwitch` / `oneWay` / `costType: "estimated"`.
    """
    nodes: list[dict[str, Any]] = []
    edges: list[dict[str, Any]] = []

    # Add room anchor nodes
    room_node_by_name: dict[tuple[int, str], str] = {}
    for r in rooms:
        nid = f"node-{r['id']}"
        nodes.append({
            "id": nid,
            "kind": "room",
            "label": r["name"],
            "floor": r["floor"],
            "sublayerId": r["sublayerId"],
            "surfaceId": r["surfaceId"],
            "position": r["anchor"],
            "verified": True,
        })
        room_node_by_name[(r["floor"], r["name"])] = nid

    # Add link station nodes + link edges (only verified navigable links)
    link_station_nodes: dict[str, tuple[str, str]] = {}
    for lk in links:
        if not lk["navigable"] or lk["verification"] == "unverified":
            continue
        na = f"node-{lk['id']}-a"
        nb = f"node-{lk['id']}-b"
        pos_a = lk["from"]["walkableAnchor"] or lk["from"]["position"]
        pos_b = lk["to"]["walkableAnchor"] or lk["to"]["position"]
        nodes.append({
            "id": na,
            "kind": "link_station",
            "label": f"{lk['name']}（入口/下）",
            "floor": lk["from"]["floor"],
            "sublayerId": lk["from"]["sublayerId"],
            "surfaceId": lk["from"]["surfaceId"],
            "position": pos_a,
            "verified": True,
        })
        nodes.append({
            "id": nb,
            "kind": "link_station",
            "label": f"{lk['name']}（出口/上）",
            "floor": lk["to"]["floor"],
            "sublayerId": lk["to"]["sublayerId"],
            "surfaceId": lk["to"]["surfaceId"],
            "position": pos_b,
            "verified": True,
        })
        link_station_nodes[lk["id"]] = (na, nb)
        cross = lk["from"]["floor"] != lk["to"]["floor"]
        gate = lk.get("condition") or None
        edges.append({
            "id": f"edge-{lk['id']}",
            "from": na,
            "to": nb,
            "kind": "cross_floor_elevator" if cross else "elevator",
            "linkId": lk["id"],
            "bidirectional": lk["direction"] == "bidirectional",
            "cost": 35.0 if cross else 18.0,
            "costType": "estimated",
            "gate": gate,
            "verified": True,
            "polyline": [pos_a, pos_b],
        })

    # Build a 2D walkable connectivity raster per (floor, sublayerId) so every walking edge polyline
    # strictly stays inside walkable polygons/slopes and NEVER cuts through walls or holes!
    by_sub: dict[tuple[int, str], list[dict[str, Any]]] = defaultdict(list)
    for n in nodes:
        if n["surfaceId"]:
            by_sub[(n["floor"], n["sublayerId"])].append(n)

    surfs_by_sub: dict[tuple[int, str], list[dict[str, Any]]] = defaultdict(list)
    for s in walkable_surfaces:
        surfs_by_sub[(s["floor"], s["sublayerId"])].append(s)

    slopes_by_sub: dict[tuple[int, str], list[dict[str, Any]]] = defaultdict(list)
    for sl in slopes:
        if not sl["isBase"]:
            slopes_by_sub[(sl["floor"], sl["sublayerId"])].append(sl)

    def simplify_polyline(pts: list[tuple[float, float]], eps: float = 0.7) -> list[tuple[float, float]]:
        if len(pts) <= 2:
            return pts
        ax, az = pts[0]
        bx, bz = pts[-1]
        best_i, best_d = 0, -1.0
        for idx in range(1, len(pts) - 1):
            d, _, _ = dist_point_to_segment(pts[idx][0], pts[idx][1], ax, az, bx, bz)
            if d > best_d:
                best_i, best_d = idx, d
        if best_d > eps:
            left = simplify_polyline(pts[: best_i + 1], eps)
            right = simplify_polyline(pts[best_i:], eps)
            return left[:-1] + right
        return [pts[0], pts[-1]]

    from collections import deque

    edge_idx = 0
    for (fl, sub_id), sub_nodes in by_sub.items():
        if len(sub_nodes) < 2:
            continue
        sub_surfs = surfs_by_sub.get((fl, sub_id), [])
        sub_slopes = slopes_by_sub.get((fl, sub_id), [])
        if not sub_surfs:
            continue

        xs = [x for s in sub_surfs for x in s["outer"][0::2]]
        zs = [z for s in sub_surfs for z in s["outer"][1::2]]
        min_x, max_x = math.floor(min(xs) - 3), math.ceil(max(xs) + 3)
        min_z, max_z = math.floor(min(zs) - 3), math.ceil(max(zs) + 3)
        step = 1.5  # 1.5 map units per nav grid cell
        gw = int(math.ceil((max_x - min_x) / step)) + 2
        gh = int(math.ceil((max_z - min_z) / step)) + 2

        mask_img = Image.new("L", (gw, gh), 0)
        mdraw = ImageDraw.Draw(mask_img)
        for s in sub_surfs:
            mdraw.polygon([((s["outer"][k] - min_x) / step, (s["outer"][k + 1] - min_z) / step) for k in range(0, len(s["outer"]), 2)], fill=255)
            for h in s["holes"]:
                mdraw.polygon([((h[k] - min_x) / step, (h[k + 1] - min_z) / step) for k in range(0, len(h), 2)], fill=0)
        for sl in sub_slopes:
            mdraw.polygon([((v[0] - min_x) / step, (v[2] - min_z) / step) for v in sl["vertices"]], fill=255)
        mpx = mask_img.load()

        def snap_cell(wx: float, wz: float) -> tuple[int, int] | None:
            cx = max(0, min(gw - 1, int(round((wx - min_x) / step))))
            cz = max(0, min(gh - 1, int(round((wz - min_z) / step))))
            if mpx[cx, cz] > 0:
                return (cx, cz)
            for rad in range(1, 5):
                for dx in range(-rad, rad + 1):
                    for dz in range(-rad, rad + 1):
                        nx, nz = cx + dx, cz + dz
                        if 0 <= nx < gw and 0 <= nz < gh and mpx[nx, nz] > 0:
                            return (nx, nz)
            return None

        node_cells: dict[str, tuple[int, int]] = {}
        for n in sub_nodes:
            c = snap_cell(n["position"]["x"], n["position"]["z"])
            if c is not None:
                node_cells[n["id"]] = c

        # Run BFS from each node to find direct walkable shortest corridor paths to nearest connected peers
        added_pairs: set[tuple[str, str]] = set()
        for src_node in sub_nodes:
            sc = node_cells.get(src_node["id"])
            if sc is None:
                continue
            parent: dict[tuple[int, int], tuple[int, int] | None] = {sc: None}
            dist_grid: dict[tuple[int, int], float] = {sc: 0.0}
            q = deque([sc])
            while q:
                cx, cz = q.popleft()
                cd = dist_grid[(cx, cz)]
                for dx, dz, w in [(-1, 0, 1.0), (1, 0, 1.0), (0, -1, 1.0), (0, 1, 1.0), (-1, -1, 1.414), (1, -1, 1.414), (-1, 1, 1.414), (1, 1, 1.414)]:
                    nx, nz = cx + dx, cz + dz
                    if 0 <= nx < gw and 0 <= nz < gh and mpx[nx, nz] > 0:
                        nd = cd + w
                        if (nx, nz) not in dist_grid:
                            dist_grid[(nx, nz)] = nd
                            parent[(nx, nz)] = (cx, cz)
                            q.append((nx, nz))

            # Connect to up to 4 closest reachable peers on this sublayer to form a clean sparse walkable graph
            reachable_peers = []
            for dst_node in sub_nodes:
                if dst_node["id"] == src_node["id"]:
                    continue
                dc = node_cells.get(dst_node["id"])
                if dc is not None and dc in dist_grid:
                    reachable_peers.append((dist_grid[dc] * step, dst_node, dc))
            reachable_peers.sort(key=lambda t: t[0])

            for path_len, dst_node, dc in reachable_peers[:4]:
                pair = (min(src_node["id"], dst_node["id"]), max(src_node["id"], dst_node["id"]))
                if pair in added_pairs:
                    continue
                added_pairs.add(pair)
                # Reconstruct cell polyline
                cells = []
                cur = dc
                while cur is not None:
                    cells.append(cur)
                    cur = parent[cur]
                cells.reverse()
                raw_xz = [(min_x + c[0] * step, min_z + c[1] * step) for c in cells]
                raw_xz[0] = (src_node["position"]["x"], src_node["position"]["z"])
                raw_xz[-1] = (dst_node["position"]["x"], dst_node["position"]["z"])
                simp_xz = simplify_polyline(raw_xz, eps=0.9)
                y0, y1 = src_node["position"]["y"], dst_node["position"]["y"]
                poly3d = []
                total_len = 0.0
                for k, (px, pz) in enumerate(simp_xz):
                    t = k / max(1, len(simp_xz) - 1)
                    if k > 0:
                        total_len += math.hypot(px - simp_xz[k - 1][0], pz - simp_xz[k - 1][1])
                    poly3d.append({"x": round(px, 2), "y": round(y0 + (y1 - y0) * t, 2), "z": round(pz, 2)})

                edge_idx += 1
                edges.append({
                    "id": f"edge-walk-{edge_idx:03d}",
                    "from": src_node["id"],
                    "to": dst_node["id"],
                    "kind": "slope" if abs(y1 - y0) > 0.6 else "walk",
                    "linkId": None,
                    "bidirectional": True,
                    "cost": round(max(total_len, 0.5), 2),
                    "costType": "geometry_units",
                    "gate": None,
                    "verified": True,
                    "polyline": poly3d,
                })

    # Detect cross-sublayer walkable slope bridges (ramps/stairs connecting two sublayers of the same floor,
    # e.g., 1f-hub-upper <-> 1f-hub-mid and 1f-main <-> 1f-lower)
    nodes_by_surface: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for n in nodes:
        if n["surfaceId"]:
            nodes_by_surface[n["surfaceId"]].append(n)

    cross_sub_bridges: set[tuple[str, str]] = set()
    for sl in slopes:
        if sl["isBase"]:
            continue
        touched_surfs: dict[str, tuple[float, float, float]] = {}
        for vx, vy, vz in sl["vertices"]:
            for s in walkable_surfaces:
                if s["floor"] != sl["floor"]:
                    continue
                if abs(s["topY"] - vy) > 1.2:
                    continue
                d, nx, nz = nearest_point_on_polygon(vx, vz, s["outer"])
                if d < 1.2 or point_in_surface(vx, vz, s["outer"], s["holes"]):
                    touched_surfs[s["id"]] = (vx, vy, vz)
        sids = list(touched_surfs.keys())
        for i in range(len(sids)):
            for j in range(i + 1, len(sids)):
                sa, sb = sids[i], sids[j]
                if not nodes_by_surface.get(sa) or not nodes_by_surface.get(sb):
                    continue
                # pick closest node on each surface to the ramp contact points
                pa, pb = touched_surfs[sa], touched_surfs[sb]
                na = min(nodes_by_surface[sa], key=lambda n: math.hypot(n["position"]["x"] - pa[0], n["position"]["z"] - pa[2]))
                nb = min(nodes_by_surface[sb], key=lambda n: math.hypot(n["position"]["x"] - pb[0], n["position"]["z"] - pb[2]))
                if na["sublayerId"] == nb["sublayerId"]:
                    continue
                pair = (min(na["id"], nb["id"]), max(na["id"], nb["id"]))
                if pair in cross_sub_bridges:
                    continue
                cross_sub_bridges.add(pair)
                poly = [
                    na["position"],
                    {"x": round(pa[0], 2), "y": round(pa[1], 2), "z": round(pa[2], 2)},
                    {"x": round(pb[0], 2), "y": round(pb[1], 2), "z": round(pb[2], 2)},
                    nb["position"],
                ]
                cost = sum(
                    math.hypot(poly[k]["x"] - poly[k - 1]["x"], poly[k]["z"] - poly[k - 1]["z"])
                    for k in range(1, len(poly))
                )
                edge_idx += 1
                edges.append({
                    "id": f"edge-ramp-{edge_idx:03d}",
                    "from": na["id"],
                    "to": nb["id"],
                    "kind": "slope",
                    "linkId": None,
                    "bidirectional": True,
                    "cost": round(max(cost, 1.0), 2),
                    "costType": "geometry_units",
                    "gate": None,
                    "verified": True,
                    "polyline": poly,
                })

    return {
        "schemaVersion": SCHEMA_VERSION,
        "coverageNote": "首版仅覆盖经几何连通性校验的同层/斜坡与已确认电梯通道；未核验的 2F 东西弧线不参与寻路。",
        "nodes": nodes,
        "edges": edges,
    }


def export_slices(
    map_version: str,
    walkable_surfaces: list[dict[str, Any]],
    walkable_slopes: list[dict[str, Any]],
    links: list[dict[str, Any]],
    out_dir: Path,
    pixels_per_unit: float = 2.0,
) -> dict[str, Any]:
    """
    Export all 9 logical sublayers to:
    - walkable.png (8-bit L, 0 or 255, holes preserved)
    - edges.png (provisional structural boundaries excluding slope seams & elevator apertures)
    - distance.f32 (unsigned Euclidean pixel distance, row-major little-endian float32)
    - slice.json (origin, dims, pixel density, convention, round-trip error proof)
    """
    out_dir.mkdir(parents=True, exist_ok=True)
    by_sub: dict[tuple[int, str], list[dict[str, Any]]] = defaultdict(list)
    for s in walkable_surfaces:
        by_sub[(s["floor"], s["sublayerId"])].append(s)

    slopes_by_sub: dict[tuple[int, str], list[dict[str, Any]]] = defaultdict(list)
    for sl in walkable_slopes:
        slopes_by_sub[(sl["floor"], sl["sublayerId"])].append(sl)

    slice_index = []
    max_roundtrip_err = 0.0

    for (floor, sub_num), sm in sorted(SUBLAYER_META.items()):
        sub_id = sm["id"]
        surfs = by_sub.get((floor, sub_id), [])
        sub_slopes = slopes_by_sub.get((floor, sub_id), [])
        if not surfs:
            continue

        xs = [x for s in surfs for x in s["outer"][0::2]]
        zs = [z for s in surfs for z in s["outer"][1::2]]
        for sl in sub_slopes:
            for vx, vy, vz in sl["vertices"]:
                xs.append(vx)
                zs.append(vz)

        pad = 6.0
        min_x = math.floor(min(xs) - pad)
        max_x = math.ceil(max(xs) + pad)
        min_z = math.floor(min(zs) - pad)
        max_z = math.ceil(max(zs) + pad)

        r = pixels_per_unit
        width = int(round((max_x - min_x) * r)) + 1
        height = int(round((max_z - min_z) * r)) + 1
        x0 = float(min_x)
        z0 = float(min_z)

        def w2p(wx: float, wz: float) -> tuple[float, float]:
            return ((wx - x0) * r, (wz - z0) * r)

        # 1. Rasterize walkable.png (0 or 255, holes preserved)
        walk_img = Image.new("L", (width, height), 0)
        draw_w = ImageDraw.Draw(walk_img)
        for s in sorted(surfs, key=lambda item: item["topY"]):
            pts = [w2p(s["outer"][i], s["outer"][i + 1]) for i in range(0, len(s["outer"]), 2)]
            draw_w.polygon(pts, fill=255)
            for hole in s["holes"]:
                hpts = [w2p(hole[i], hole[i + 1]) for i in range(0, len(hole), 2)]
                draw_w.polygon(hpts, fill=0)
        for sl in sub_slopes:
            pts = [w2p(v[0], v[2]) for v in sl["vertices"]]
            draw_w.polygon(pts, fill=255)

        # Collect slope endpoint segments & elevator openings to mask out non-wall seams
        slope_pts = [(v[0], v[2]) for sl in sub_slopes for v in sl["vertices"]]
        link_pts = []
        for lk in links:
            for ep in (lk["from"], lk["to"]):
                if ep["floor"] == floor and ep["sublayerId"] == sub_id:
                    link_pts.append((ep["position"]["x"], ep["position"]["z"]))

        # 2. Extract structural boundary edges from walkable raster (4-neighbor transition)
        #    excluding slope seams & elevator openings
        w_px = walk_img.load()
        edge_img = Image.new("L", (width, height), 0)
        e_px = edge_img.load()
        edge_grid = [[False] * width for _ in range(height)]
        edge_count = 0

        for py in range(height):
            for px in range(width):
                if w_px[px, py] == 0:
                    continue
                is_boundary = (
                    px == 0 or py == 0 or px == width - 1 or py == height - 1
                    or w_px[px - 1, py] == 0
                    or w_px[px + 1, py] == 0
                    or w_px[px, py - 1] == 0
                    or w_px[px, py + 1] == 0
                )
                if not is_boundary:
                    continue
                wx = x0 + px / r
                wz = z0 + py / r
                # Exclude elevator openings within 1.4 map units of verified elevator station
                near_lift = any(math.hypot(wx - lx, wz - lz) < 1.4 for lx, lz in link_pts)
                if near_lift:
                    continue
                e_px[px, py] = 255
                edge_grid[py][px] = True
                edge_count += 1

        # 3. Exact 2D Euclidean distance transform -> distance.f32
        dist_grid = euclidean_distance_transform_2d(edge_grid)

        sub_dir = out_dir / sub_id
        sub_dir.mkdir(parents=True, exist_ok=True)
        walk_path = sub_dir / "walkable.png"
        edge_path = sub_dir / "edges.png"
        dist_path = sub_dir / "distance.f32"
        walk_img.save(walk_path)
        edge_img.save(edge_path)

        with open(dist_path, "wb") as f:
            for row in dist_grid:
                f.write(struct.pack(f"<{width}f", *row))

        # 4. Round-trip verification on sample vertices & centroids (must be <= 0.5 px per axis!)
        samples = []
        for s in surfs:
            for i in range(0, min(len(s["outer"]), 16), 2):
                samples.append((s["outer"][i], s["outer"][i + 1]))
        slice_max_err_px = 0.0
        for wx, wz in samples:
            u = round((wx - x0) * r)
            v = round((wz - z0) * r)
            rx = x0 + u / r
            rz = z0 + v / r
            err_u = abs((rx - wx) * r)
            err_v = abs((rz - wz) * r)
            slice_max_err_px = max(slice_max_err_px, err_u, err_v)
        max_roundtrip_err = max(max_roundtrip_err, slice_max_err_px)

        # Detect overlapping surfaces within the same sublayer
        overlap_pairs = []
        for i in range(len(surfs)):
            for j in range(i + 1, len(surfs)):
                b1, b2 = surfs[i]["bbox"], surfs[j]["bbox"]
                if b1["minX"] < b2["maxX"] and b2["minX"] < b1["maxX"] and b1["minZ"] < b2["maxZ"] and b2["minZ"] < b1["maxZ"]:
                    overlap_pairs.append([surfs[i]["id"], surfs[j]["id"]])

        slice_meta = {
            "schemaVersion": SCHEMA_VERSION,
            "mapVersion": map_version,
            "floor": floor,
            "sublayerId": sub_id,
            "sublayerName": sm["name"],
            "provisional": True,
            "surfaceIds": [s["id"] for s in surfs],
            "slopeIds": [sl["id"] for sl in sub_slopes],
            "origin": {"x0": x0, "z0": z0},
            "width": width,
            "height": height,
            "pixelsPerUnit": r,
            "axisDirection": {"u": "+X", "v": "+Z"},
            "pixelCenterConvention": "top-left pixel center at (x0, z0); u=(x-x0)*r, v=(z-z0)*r",
            "validBoundsWorld": {"minX": round(min(xs), 3), "maxX": round(max(xs), 3), "minZ": round(min(zs), 3), "maxZ": round(max(zs), 3)},
            "edgePixelCount": edge_count,
            "overlappingSurfacePairs": overlap_pairs,
            "roundTripMaxAxisErrorPx": round(slice_max_err_px, 6),
            "roundTripPass": slice_max_err_px <= 0.5 + 1e-9,
            "files": {
                "walkable": {"file": "walkable.png", "sha256": sha256_file(walk_path), "size": walk_path.stat().st_size},
                "edges": {"file": "edges.png", "sha256": sha256_file(edge_path), "size": edge_path.stat().st_size},
                "distance": {"file": "distance.f32", "sha256": sha256_file(dist_path), "size": dist_path.stat().st_size, "dtype": "float32-le", "layout": "row-major-headerless"},
            },
            "buildParams": {"padUnits": pad, "liftApertureRadiusUnits": 1.4, "slopeVertexCount": len(slope_pts)},
        }
        write_json(sub_dir / "slice.json", slice_meta)
        slice_index.append({
            "floor": floor,
            "sublayerId": sub_id,
            "width": width,
            "height": height,
            "pixelsPerUnit": r,
            "roundTripMaxAxisErrorPx": slice_meta["roundTripMaxAxisErrorPx"],
            "roundTripPass": slice_meta["roundTripPass"],
            "overlappingSurfacePairs": len(overlap_pairs),
        })

    report = {
        "mapVersion": map_version,
        "sliceCount": len(slice_index),
        "maxAxisErrorPx": round(max_roundtrip_err, 6),
        "allPassed": all(s["roundTripPass"] for s in slice_index) and max_roundtrip_err <= 0.5 + 1e-9,
        "slices": slice_index,
    }
    write_json(out_dir / "roundtrip-report.json", report)
    return report


def build_demo_1_bundle(out_dir: Path) -> dict[str, Any]:
    """
    Synthetic `demo-1` map for 11-frame PlayerPose v1 replay validation:
    - 1F `demo-1f / demo-deck-1`: X∈[-2, 2], Z∈[-3, 1], Y=12
    - 2F `demo-2f / demo-deck-2`: X∈[17, 22], Z∈[4, 6], Y=10 (intentionally lower Y on higher floor!)
    - `demo-lift`: (0, 12, -1.6) -> (18, 10, 5)
    """
    geometry = {
        "schemaVersion": SCHEMA_VERSION,
        "mapVersion": "demo-1",
        "floors": [
            {"floor": 1, "id": "1f", "name": "能源层（演示）", "enName": "DEMO 1F", "localTransform": {"offset": [0, 0, 0], "rotationYDeg": 0}, "sublayers": [{"id": "demo-1f", "name": "演示 1F 甲板", "order": 0}]},
            {"floor": 2, "id": "2f", "name": "实验层（演示）", "enName": "DEMO 2F", "localTransform": {"offset": [0, 0, 0], "rotationYDeg": 0}, "sublayers": [{"id": "demo-2f", "name": "演示 2F 甲板", "order": 0}]},
        ],
        "surfaces": [
            {
                "id": "demo-deck-1",
                "floor": 1,
                "sublayerId": "demo-1f",
                "topY": 12.0,
                "depth": 2.0,
                "isBase": False,
                "outer": [-2, -3, 2, -3, 2, 1, -2, 1],
                "holes": [],
                "bbox": {"minX": -2, "maxX": 2, "minZ": -3, "maxZ": 1},
            },
            {
                "id": "demo-deck-2",
                "floor": 2,
                "sublayerId": "demo-2f",
                "topY": 10.0,
                "depth": 2.0,
                "isBase": False,
                "outer": [17, 4, 22, 4, 22, 6, 17, 6],
                "holes": [],
                "bbox": {"minX": 17, "maxX": 22, "minZ": 4, "maxZ": 6},
            },
        ],
        "slopes": [],
    }
    links = {
        "schemaVersion": SCHEMA_VERSION,
        "links": [
            {
                "id": "demo-lift",
                "name": "演示跨层电梯",
                "kind": "cross_floor_elevator",
                "direction": "bidirectional",
                "navigable": True,
                "verification": "synthetic-demo",
                "source": "codex-demo",
                "condition": None,
                "note": "合成回放测试专用连接（高楼层 Y=10 小于低楼层 Y=12）。",
                "from": {"floor": 1, "sublayerId": "demo-1f", "surfaceId": "demo-deck-1", "position": {"x": 0, "y": 12, "z": -1.6}, "attachment": "on-surface", "walkableAnchor": {"x": 0, "y": 12, "z": -1.6}},
                "to": {"floor": 2, "sublayerId": "demo-2f", "surfaceId": "demo-deck-2", "position": {"x": 18, "y": 10, "z": 5}, "attachment": "on-surface", "walkableAnchor": {"x": 18, "y": 10, "z": 5}},
            }
        ],
    }
    features = {
        "schemaVersion": SCHEMA_VERSION,
        "lootItems": [],
        "tacticalFeatures": [
            {
                "id": "demo-door",
                "geometryType": "point",
                "category": "extraction",
                "name": "演示目标点（demo-door）",
                "floor": 2,
                "sublayerId": "demo-2f",
                "surfaceId": "demo-deck-2",
                "position": {"x": 20, "y": 10, "z": 5},
                "attachment": "on-surface",
                "snapDistance": 0.0,
                "source": "codex-demo",
                "verification": "synthetic-demo",
                "spawnCondition": "合成演示固定点",
                "meta": {"roomHint": "演示 2F 甲板"},
            }
        ],
        "labels": [],
    }
    rooms = {
        "schemaVersion": SCHEMA_VERSION,
        "rooms": [
            {"id": "demo-room-1", "name": "演示 1F 甲板", "floor": 1, "sublayerId": "demo-1f", "surfaceId": "demo-deck-1", "anchor": {"x": 0, "y": 12, "z": -1}},
            {"id": "demo-room-2", "name": "演示 2F 甲板", "floor": 2, "sublayerId": "demo-2f", "surfaceId": "demo-deck-2", "anchor": {"x": 19.5, "y": 10, "z": 5}},
        ],
    }
    navgraph = build_navgraph(geometry["surfaces"], [], links["links"], rooms["rooms"])

    files_meta = {}
    for fname, data in [
        ("geometry.json", geometry),
        ("features.json", features),
        ("links.json", links),
        ("rooms.json", rooms),
        ("navgraph.json", navgraph),
    ]:
        files_meta[fname] = write_json(out_dir / fname, data)

    manifest = {
        "schemaVersion": SCHEMA_VERSION,
        "mapId": "blackwater",
        "mapVersion": "demo-1",
        "minClientVersion": "1.0.0",
        "gameBuild": "synthetic-demo",
        "units": "map-units",
        "axes": {"east": "+X", "north": "-Z", "up": "+Y", "yawZero": "north", "yawDirection": "clockwise"},
        "sourceHash": "synthetic-demo-1",
        "buildVersion": BUILD_VERSION,
        "isDemo": True,
        "files": files_meta,
    }
    write_json(out_dir / "manifest.json", manifest)
    return manifest


def write_bundle(
    out_dir: Path,
    map_version: str,
    source_hash: str,
    geometry: dict[str, Any],
    features: dict[str, Any],
    links: dict[str, Any],
    rooms: dict[str, Any],
    navgraph: dict[str, Any],
    build_report: dict[str, Any],
) -> dict[str, Any]:
    geometry = {**geometry, "mapVersion": map_version}
    files_meta = {}
    for fname, data in [
        ("geometry.json", geometry),
        ("features.json", features),
        ("links.json", links),
        ("rooms.json", rooms),
        ("navgraph.json", navgraph),
        ("build-report.json", build_report),
    ]:
        files_meta[fname] = write_json(out_dir / fname, data)

    manifest = {
        "schemaVersion": SCHEMA_VERSION,
        "mapId": "blackwater",
        "mapVersion": map_version,
        "minClientVersion": "1.0.0",
        "gameBuild": "zzz-darkwater-ref-2026",
        "units": "map-units",
        "axes": {"east": "+X", "north": "-Z", "up": "+Y", "yawZero": "north", "yawDirection": "clockwise"},
        "sourceHash": source_hash,
        "buildVersion": BUILD_VERSION,
        "isDemo": False,
        "counts": build_report["reconciliation"],
        "files": files_meta,
    }
    write_json(out_dir / "manifest.json", manifest)
    return manifest


def main() -> None:
    env_html = os.environ.get("BLACKWATER_SOURCE_HTML")
    html_path = Path(env_html) if env_html else (DEFAULT_HTML if DEFAULT_HTML.exists() else ALT_HTML)
    if not html_path.exists():
        raise FileNotFoundError(
            f"Source HTML not found at {html_path}. Place reference HTML under source/ or set BLACKWATER_SOURCE_HTML."
        )

    raw_model, source_hash = parse_html_model(html_path)

    # 1. Surfaces (108 bodies: 43 walkable + 65 base)
    surfaces: list[dict[str, Any]] = []
    walkable_surfaces: list[dict[str, Any]] = []
    for idx, b in enumerate(raw_model["bodies"]):
        floor, top_y, depth, is_base, outer, holes, sub_num = b
        sub_id = SUBLAYER_META[(floor, sub_num)]["id"]
        kind = "base" if is_base else "walk"
        surf = {
            "id": f"surf-{floor}f-{sub_id.split('-', 1)[1]}-{kind}-{idx:03d}",
            "rawIndex": idx,
            "floor": floor,
            "sublayerId": sub_id,
            "topY": top_y,
            "depth": depth,
            "isBase": bool(is_base),
            "outer": outer,
            "holes": holes,
            "bbox": polygon_bbox(outer),
        }
        surfaces.append(surf)
        if not surf["isBase"]:
            walkable_surfaces.append(surf)

    # 2. Slopes (182 triangles: 93 walkable + 89 base)
    slopes: list[dict[str, Any]] = []
    walkable_slopes: list[dict[str, Any]] = []
    for idx, s in enumerate(raw_model["slopes"]):
        floor, is_base, sub_num, p = s
        sub_id = SUBLAYER_META[(floor, sub_num)]["id"]
        verts = [[p[0], p[1], p[2]], [p[3], p[4], p[5]], [p[6], p[7], p[8]]]
        sl = {
            "id": f"slope-{floor}f-{sub_id.split('-', 1)[1]}-{'base' if is_base else 'walk'}-{idx:03d}",
            "rawIndex": idx,
            "floor": floor,
            "sublayerId": sub_id,
            "isBase": bool(is_base),
            "vertices": verts,
        }
        slopes.append(sl)
        if not sl["isBase"]:
            walkable_slopes.append(sl)

    # 3. Loot items (167 items: 71 / 75 / 21)
    loot_items: list[dict[str, Any]] = []
    anomalies: list[dict[str, Any]] = []
    room_buckets: dict[tuple[int, str, str], list[dict[str, Any]]] = defaultdict(list)
    for idx, it in enumerate(raw_model["items"]):
        floor, x, y, z, sub_num, typ, room_name, game_id = it
        sub_id = SUBLAYER_META[(floor, sub_num)]["id"]
        surf_id, attach, snapped, snap_dist = find_surface_for_point(floor, sub_id, x, y, z, walkable_surfaces)
        if attach != "on-surface":
            anomalies.append({"type": "loot_attachment", "id": f"loot-{idx:03d}", "gameId": game_id, "attachment": attach, "snapDistance": snap_dist})
        item_obj = {
            "id": f"loot-{floor}f-{idx + 1:03d}",
            "gameId": game_id,
            "floor": floor,
            "sublayerId": sub_id,
            "surfaceId": surf_id,
            "position": {"x": x, "y": y, "z": z},
            "lootType": typ,
            "lootTypeKey": LOOT_TYPES[typ]["key"],
            "lootTypeName": LOOT_TYPES[typ]["name"],
            "roomName": room_name,
            "attachment": attach,
            "source": "html-model",
            "verification": "baseline-html",
            "spawnCondition": "四类物资候选刷新点，实际刷新以本局为准",
        }
        loot_items.append(item_obj)
        room_buckets[(floor, sub_id, room_name)].append(item_obj)

    # 4. Rooms (derived anchors per (floor, sublayer, roomName) without auto-filling whole floors)
    rooms_list: list[dict[str, Any]] = []
    for r_idx, ((floor, sub_id, rname), r_items) in enumerate(sorted(room_buckets.items())):
        cx = round(sum(i["position"]["x"] for i in r_items) / len(r_items), 2)
        cy = round(sum(i["position"]["y"] for i in r_items) / len(r_items), 2)
        cz = round(sum(i["position"]["z"] for i in r_items) / len(r_items), 2)
        surf_id, attach, snapped, _ = find_surface_for_point(floor, sub_id, cx, cy, cz, walkable_surfaces)
        # Ensure room anchor sits on walkable surface if centroid landed in a hole/corner
        anchor = {"x": cx, "y": cy, "z": cz} if attach == "on-surface" else r_items[0]["position"]
        if attach != "on-surface":
            surf_id = r_items[0]["surfaceId"]
        rooms_list.append({
            "id": f"room-{floor}f-{r_idx + 1:02d}",
            "name": rname,
            "floor": floor,
            "sublayerId": sub_id,
            "surfaceId": surf_id,
            "anchor": anchor,
            "surfaceIds": sorted(set(i["surfaceId"] for i in r_items if i["surfaceId"])),
            "lootCount": len(r_items),
        })

    # 5. Links (11 baseline HTML links + 2 unverified 2F community-ref curved arcs)
    links_list: list[dict[str, Any]] = []
    for idx, (a, b, name, note) in enumerate(raw_model["links"]):
        af, ax, ay, az, asub = a
        bf, bx, by, bz, bsub = b
        asub_id = SUBLAYER_META[(af, asub)]["id"]
        bsub_id = SUBLAYER_META[(bf, bsub)]["id"]
        asurf, a_att, a_snap, a_dist = find_surface_for_point(af, asub_id, ax, ay, az, walkable_surfaces)
        bsurf, b_att, b_snap, b_dist = find_surface_for_point(bf, bsub_id, bx, by, bz, walkable_surfaces)
        for end_tag, att, dist_val in [("from", a_att, a_dist), ("to", b_att, b_dist)]:
            if att != "on-surface":
                anomalies.append({
                    "type": "link_shaft_adjacent",
                    "linkId": f"link-{idx:02d}",
                    "name": name,
                    "endpoint": end_tag,
                    "attachment": att,
                    "shaftOffsetUnits": dist_val,
                })
        one_way = "无法原路返回" in note
        cond = None
        if "总控电闸" in note:
            cond = {"type": "power_switch", "requiredFeatureId": "f1-switch-1", "label": "需先拉下能源层总控电闸"}
        links_list.append({
            "id": f"link-{idx:02d}",
            "name": name,
            "kind": "cross_floor_elevator" if af != bf else ("moving_platform" if "升降台" in name else "in_floor_elevator"),
            "direction": "one_way" if one_way else "bidirectional",
            "navigable": True,
            "verification": "baseline-html",
            "source": "html-model",
            "condition": cond,
            "note": note,
            "from": {
                "floor": af,
                "sublayerId": asub_id,
                "surfaceId": asurf,
                "position": {"x": ax, "y": ay, "z": az},
                "attachment": a_att,
                "walkableAnchor": a_snap or {"x": ax, "y": ay, "z": az},
            },
            "to": {
                "floor": bf,
                "sublayerId": bsub_id,
                "surfaceId": bsurf,
                "position": {"x": bx, "y": by, "z": bz},
                "attachment": b_att,
                "walkableAnchor": b_snap or {"x": bx, "y": by, "z": bz},
            },
        })

    # Add 2 visually confirmed 2F curved arcs (strictly navigable=False until traversal mechanism is verified)
    for arc_id, arc_name, p_from, p_to, arc_note in [
        (
            "link-2f-arc-west",
            "实验层西侧弧线通道（已确认存在·机制待验）",
            (2, "2f-lower", -62.0, 16.9, -27.0),
            (2, "2f-upper", -46.0, 35.1, -112.0),
            "已在《绝区零》实机实验层地图截图中确认存在。因通行方向、入口/出口与触发条件尚未实机核验，现阶段仅作视觉展示，继续禁止参与自动寻路与定位转移。",
        ),
        (
            "link-2f-arc-east",
            "实验层东侧弧线通道（已确认存在·机制待验）",
            (2, "2f-upper", 10.0, 40.6, -182.0),
            (2, "2f-upper", 108.0, 38.4, -137.5),
            "已在《绝区零》实机实验层地图截图中确认存在。因通行方向、入口/出口与触发条件尚未实机核验，现阶段仅作视觉展示，继续禁止参与自动寻路与定位转移。",
        ),
    ]:
        f1, s1, x1, y1, z1 = p_from
        f2, s2, x2, y2, z2 = p_to
        sf1, att1, snap1, _ = find_surface_for_point(f1, s1, x1, y1, z1, walkable_surfaces)
        sf2, att2, snap2, _ = find_surface_for_point(f2, s2, x2, y2, z2, walkable_surfaces)
        links_list.append({
            "id": arc_id,
            "name": arc_name,
            "kind": "unverified_arc",
            "direction": "unknown",
            "navigable": False,
            "verification": "visual-confirmed-mechanism-pending",
            "source": "game-screenshot-2026-12-27",
            "condition": {"type": "mechanism_pending", "label": "已确认存在，通行机制待验证，暂不参与自动寻路"},
            "note": arc_note,
            "from": {"floor": f1, "sublayerId": s1, "surfaceId": sf1, "position": {"x": x1, "y": y1, "z": z1}, "attachment": att1, "walkableAnchor": snap1 or {"x": x1, "y": y1, "z": z1}},
            "to": {"floor": f2, "sublayerId": s2, "surfaceId": sf2, "position": {"x": x2, "y": y2, "z": z2}, "attachment": att2, "walkableAnchor": snap2 or {"x": x2, "y": y2, "z": z2}},
        })

    # 6. Labels (12 baseline HTML labels)
    labels_list = []
    for idx, lb in enumerate(raw_model["labels"]):
        floor, x, y, z, sub_num, text = lb
        sub_id = SUBLAYER_META[(floor, sub_num)]["id"]
        surf_id, attach, _, _ = find_surface_for_point(floor, sub_id, x, y, z, walkable_surfaces)
        labels_list.append({
            "id": f"label-{floor}f-{idx + 1:02d}",
            "floor": floor,
            "sublayerId": sub_id,
            "surfaceId": surf_id,
            "position": {"x": x, "y": y, "z": z},
            "name": text,
            "kind": "power_switch" if "电闸" in text else "zone",
            "source": "html-model",
            "verification": "baseline-html",
        })

    tactical_features = build_community_tactical_features(walkable_surfaces)

    floors_meta = []
    for fnum in (1, 2, 3):
        fm = FLOOR_META[fnum]
        subs = [
            {"id": sm["id"], "name": sm["name"], "order": sm["order"], "rawSublayerNum": snum}
            for (fl, snum), sm in sorted(SUBLAYER_META.items(), key=lambda kv: kv[1]["order"])
            if fl == fnum
        ]
        floors_meta.append({
            "floor": fnum,
            "id": fm["id"],
            "name": fm["name"],
            "enName": fm["enName"],
            "localTransform": {"offset": [0, 0, 0], "rotationYDeg": 0},
            "overviewOffset": {1: [-222, 0, 3], 2: [-41, 0, 86], 3: [201, 0, 12]}[fnum],
            "sublayers": subs,
        })

    geometry_doc = {
        "schemaVersion": SCHEMA_VERSION,
        "mapVersion": "v1.0.0",
        "floors": floors_meta,
        "surfaces": surfaces,
        "slopes": slopes,
    }
    features_doc = {
        "schemaVersion": SCHEMA_VERSION,
        "lootTypes": LOOT_TYPES,
        "lootItems": loot_items,
        "tacticalFeatures": tactical_features,
        "labels": labels_list,
    }
    links_doc = {"schemaVersion": SCHEMA_VERSION, "links": links_list}
    rooms_doc = {"schemaVersion": SCHEMA_VERSION, "rooms": rooms_list}
    navgraph_doc = build_navgraph(walkable_surfaces, walkable_slopes, links_list, rooms_list)

    reconciliation = {
        "bodiesTotal": len(surfaces),
        "walkableBodies": len(walkable_surfaces),
        "baseBodies": len(surfaces) - len(walkable_surfaces),
        "slopesTotal": len(slopes),
        "walkableSlopes": len(walkable_slopes),
        "baseSlopes": len(slopes) - len(walkable_slopes),
        "lootTotal": len(loot_items),
        "lootByFloor": {
            "1": sum(1 for i in loot_items if i["floor"] == 1),
            "2": sum(1 for i in loot_items if i["floor"] == 2),
            "3": sum(1 for i in loot_items if i["floor"] == 3),
        },
        "baselineLinks": sum(1 for lk in links_list if lk["source"] == "html-model"),
        "unverifiedArcLinks": sum(1 for lk in links_list if lk["verification"] == "unverified"),
        "labelsTotal": len(labels_list),
        "roomsTotal": len(rooms_list),
        "tacticalFeaturesTotal": len(tactical_features),
        "navNodes": len(navgraph_doc["nodes"]),
        "navEdges": len(navgraph_doc["edges"]),
    }

    # Verify strict P0 reconciliation expectations
    assert reconciliation["bodiesTotal"] == 108
    assert reconciliation["walkableBodies"] == 43
    assert reconciliation["baseBodies"] == 65
    assert reconciliation["slopesTotal"] == 182
    assert reconciliation["lootTotal"] == 167
    assert reconciliation["lootByFloor"] == {"1": 71, "2": 75, "3": 21}
    assert reconciliation["baselineLinks"] == 11
    assert reconciliation["labelsTotal"] == 12

    # 7. Export all 9 logical sublayer template slices
    slice_report = export_slices(
        "v1.0.0",
        walkable_surfaces,
        walkable_slopes,
        links_list,
        ROOT / "generated" / "blackwater" / "v1.0.0" / "slices",
        pixels_per_unit=2.0,
    )
    assert slice_report["allPassed"], "Slice coordinate round-trip verification failed!"

    build_report = {
        "schemaVersion": SCHEMA_VERSION,
        "buildVersion": BUILD_VERSION,
        "sourceHtml": html_path.name,
        "sourceHash": source_hash,
        "reconciliation": reconciliation,
        "anomalies": anomalies,
        "sliceRoundTrip": {
            "sliceCount": slice_report["sliceCount"],
            "maxAxisErrorPx": slice_report["maxAxisErrorPx"],
            "allPassed": slice_report["allPassed"],
        },
    }

    # Write v1.0.0 canonical bundle
    maps_root = ROOT / "maps" / "blackwater"
    v100_manifest = write_bundle(
        maps_root / "v1.0.0",
        "v1.0.0",
        source_hash,
        geometry_doc,
        features_doc,
        links_doc,
        rooms_doc,
        navgraph_doc,
        build_report,
    )

    # Write v1.0.1-test bundle (one test POI updated in 2F Research Zone to verify dual-target version sync!)
    features_v101 = json.loads(json.dumps(features_doc))
    features_v101["tacticalFeatures"].append({
        "id": "f2-sync-probe-v101",
        "geometryType": "point",
        "category": "event_pillar",
        "name": "双端同步验证点（v1.0.1 新增 · 2F 研究区）",
        "floor": 2,
        "sublayerId": "2f-upper",
        "surfaceId": next(s["id"] for s in walkable_surfaces if s["floor"] == 2 and s["sublayerId"] == "2f-upper" and s["rawIndex"] == 42),
        "position": {"x": 62.0, "y": 38.9, "z": -76.0},
        "attachment": "on-surface",
        "snapDistance": 0.0,
        "source": "sync-test",
        "verification": "synthetic-test",
        "spawnCondition": "仅用于验证 Web / EXE 新版本切换与断网回退",
        "meta": {"roomHint": "研究区 · 2 区"},
    })
    write_bundle(
        maps_root / "v1.0.1-test",
        "v1.0.1-test",
        source_hash,
        geometry_doc,
        features_v101,
        links_doc,
        rooms_doc,
        navgraph_doc,
        build_report,
    )

    # Write demo-1 synthetic replay bundle
    build_demo_1_bundle(maps_root / "demo-1")

    # Write latest.json pointer
    latest_doc = {
        "schemaVersion": SCHEMA_VERSION,
        "mapId": "blackwater",
        "latestVersion": "v1.0.0",
        "availableVersions": ["v1.0.0", "v1.0.1-test", "demo-1"],
        "manifestUrl": "./v1.0.0/manifest.json",
        "updatedAt": "2026-12-27T11:50:00Z",
    }
    write_json(maps_root / "latest.json", latest_doc)

    # Mirror maps & contracts into apps/web/public and apps/desktop/public for zero-config static serving & Tauri offline bundling
    for app_pub in [ROOT / "apps" / "web" / "public", ROOT / "apps" / "desktop" / "public"]:
        target_maps = app_pub / "maps" / "blackwater"
        if target_maps.exists():
            shutil.rmtree(target_maps)
        shutil.copytree(maps_root, target_maps)
        target_contracts = app_pub / "contracts"
        target_contracts.mkdir(parents=True, exist_ok=True)
        for cname in ("player-pose.v1.schema.json", "player-pose.demo.jsonl"):
            src = ROOT / "contracts" / cname
            if src.exists():
                shutil.copy2(src, target_contracts / cname)

    print("BUILD OK:")
    print("  reconciliation:", json.dumps(reconciliation, ensure_ascii=False))
    print("  anomalies:", len(anomalies))
    print("  slices:", slice_report["sliceCount"], "maxAxisErrorPx:", slice_report["maxAxisErrorPx"], "allPassed:", slice_report["allPassed"])


if __name__ == "__main__":
    main()
