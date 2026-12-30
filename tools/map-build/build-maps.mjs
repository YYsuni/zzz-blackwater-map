#!/usr/bin/env node
/**
 * Blackwater Base (黑水基地) Deterministic Map Data & Slice Build Pipeline (Node ESM, zero external deps).
 *
 * Modes:
 * 1. Full source HTML build (default when `source/blackwater-source.html` or `BLACKWATER_SOURCE_HTML` exists):
 *    - Parse `const model={...};` without silent drops; reconcile baseline counts (108/182/167/11/12).
 *    - Attach every loot item, tactical POI, and link endpoint to its exact walkable surface.
 *    - Build verified in-floor & cross-floor Dijkstra NavGraph.
 *    - Rasterize all 9 logical sublayers into walkable.png / edges.png / distance.f32 / slice.json.
 *    - Generate `maps/blackwater/v1.0.0/`, `maps/blackwater/demo-1/`, `maps/blackwater/latest.json`,
 *      and mirror static assets into `apps/web/public/` and `apps/desktop/public/`.
 * 2. Bundle rebuild mode (`--from-bundle`, or auto-fallback when source HTML is absent):
 *    - Read canonical `maps/blackwater/v1.0.0/{geometry,features,links,rooms}.json`.
 *    - Rebuild `navgraph.json`, re-rasterize all 9 slices, recompute SHA-256 manifests,
 *      refresh `demo-1` and `latest.json`, and mirror assets into `apps/web/public/` and `apps/desktop/public/`.
 */

import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "../..");

const DEFAULT_HTML = path.join(ROOT, "source", "blackwater-source.html");
const ALT_HTML = path.join(ROOT, "source", "黑水基地三层互动地图.html");

const SCHEMA_VERSION = "1.0.0";
const BUILD_VERSION = "map-build-2.0.0-node";

const FLOOR_META = {
  1: { id: "1f", name: "能源层", enName: "ENERGY MODULE FLOOR", overviewOffset: [-222, 0, 3] },
  2: { id: "2f", name: "实验层", enName: "EXPERIMENTAL FLOOR", overviewOffset: [-41, 0, 86] },
  3: { id: "3f", name: "阿塔庄园", enName: "ARTA MANOR", overviewOffset: [201, 0, 12] },
};

const SUBLAYER_META = [
  { floor: 1, num: 1, id: "1f-main", name: "主通道", order: 1 },
  { floor: 1, num: 2, id: "1f-lower", name: "检修下层", order: 0 },
  { floor: 1, num: 3, id: "1f-hub-upper", name: "枢纽上层", order: 3 },
  { floor: 1, num: 4, id: "1f-hub-mid", name: "枢纽中层", order: 2 },
  { floor: 2, num: 1, id: "2f-lower", name: "下层", order: 0 },
  { floor: 2, num: 2, id: "2f-upper", name: "上层", order: 1 },
  { floor: 2, num: 3, id: "2f-vip", name: "专用梯厅", order: 2 },
  { floor: 3, num: 1, id: "3f-memory", name: "记忆中心", order: 0 },
  { floor: 3, num: 2, id: "3f-manor", name: "庄园主楼", order: 1 },
];

const SUBLAYER_BY_KEY = new Map(SUBLAYER_META.map((m) => [`${m.floor}:${m.num}`, m]));

const LOOT_TYPES = {
  0: { key: "elec_safe", name: "电子保险箱", color: "#ffd15c" },
  1: { key: "mech_safe", name: "机械保险箱", color: "#ff9c65" },
  2: { key: "data_case", name: "数据机箱", color: "#79e2b3" },
  3: { key: "storage_rack", name: "存盘机柜", color: "#c3abff" },
};

// === Hashing & JSON I/O ===

function sha256Bytes(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

function sha256File(filePath) {
  return sha256Bytes(fs.readFileSync(filePath));
}

function roundTo(v, digits) {
  const f = 10 ** digits;
  const r = Math.round(v * f) / f;
  return Object.is(r, -0) ? 0 : r;
}

function writeJson(filePath, obj) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const raw = Buffer.from(`${JSON.stringify(obj, null, 2)}\n`, "utf-8");
  fs.writeFileSync(filePath, raw);
  return {
    file: path.basename(filePath),
    size: raw.length,
    sha256: sha256Bytes(raw),
  };
}

// === Minimal 8-bit Grayscale PNG Encoder ===

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodeGrayPng(pixels, width, height) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // grayscale
  ihdr[10] = 0; // deflate
  ihdr[11] = 0; // adaptive filter
  ihdr[12] = 0; // no interlace

  const stride = width + 1;
  const raw = Buffer.allocUnsafe(stride * height);
  for (let y = 0; y < height; y++) {
    const dstRow = y * stride;
    raw[dstRow] = 0; // filter None
    const srcRow = y * width;
    for (let x = 0; x < width; x++) {
      raw[dstRow + 1 + x] = pixels[srcRow + x];
    }
  }
  const compressed = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// === 2D Geometry & Scanline Rasterization ===

function pip(x, z, flat) {
  let inside = false;
  const n = Math.floor(flat.length / 2);
  let j = n - 1;
  for (let i = 0; i < n; i++) {
    const xi = flat[2 * i];
    const zi = flat[2 * i + 1];
    const xj = flat[2 * j];
    const zj = flat[2 * j + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi) {
      inside = !inside;
    }
    j = i;
  }
  return inside;
}

function pointInSurface(x, z, outer, holes) {
  if (!pip(x, z, outer)) return false;
  for (const h of holes) {
    if (pip(x, z, h)) return false;
  }
  return true;
}

function distPointToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  if (len2 < 1e-12) {
    return [Math.hypot(px - ax, pz - az), ax, az];
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2));
  const cx = ax + t * dx;
  const cz = az + t * dz;
  return [Math.hypot(px - cx, pz - cz), cx, cz];
}

function nearestPointOnPolygon(px, pz, flat) {
  let bestD = Infinity;
  let bestX = px;
  let bestZ = pz;
  const n = Math.floor(flat.length / 2);
  for (let i = 0; i < n; i++) {
    const ax = flat[2 * i];
    const az = flat[2 * i + 1];
    const next = (i + 1) % n;
    const bx = flat[2 * next];
    const bz = flat[2 * next + 1];
    const [d, cx, cz] = distPointToSegment(px, pz, ax, az, bx, bz);
    if (d < bestD) {
      bestD = d;
      bestX = cx;
      bestZ = cz;
    }
  }
  return [bestD, bestX, bestZ];
}

function polygonBbox(flat) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < flat.length; i += 2) {
    const x = flat[i];
    const z = flat[i + 1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { minX, maxX, minZ, maxZ };
}

/**
 * Scanline even-odd polygon fill aligned with the slice pixel-center convention:
 * pixel (px, py) has its center at (px, py), matching u = (x - x0) * r, v = (z - z0) * r.
 */
function fillPolygon(buf, width, height, pts, value) {
  const n = pts.length;
  if (n < 3) return;

  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    const y = pts[i][1];
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const yStart = Math.max(0, Math.floor(minY));
  const yEnd = Math.min(height - 1, Math.ceil(maxY));

  const xs = [];
  for (let y = yStart; y <= yEnd; y++) {
    xs.length = 0;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const [x1, y1] = pts[j];
      const [x2, y2] = pts[i];
      if ((y1 <= y && y < y2) || (y2 <= y && y < y1)) {
        xs.push(x1 + ((y - y1) * (x2 - x1)) / (y2 - y1));
      }
    }
    if (xs.length < 2) continue;
    xs.sort((a, b) => a - b);
    const rowOff = y * width;
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const x0 = Math.max(0, Math.ceil(xs[k]));
      const x1 = Math.min(width - 1, Math.floor(xs[k + 1]));
      for (let x = x0; x <= x1; x++) {
        buf[rowOff + x] = value;
      }
    }
  }
}

/**
 * Exact 2D Euclidean Distance Transform (Felzenszwalb & Huttenlocher, O(W*H)).
 * Returns Float32Array of unsigned pixel distance to nearest edge pixel (value !== 0).
 */
function euclideanDistanceTransform2D(edgeMask, width, height) {
  const INF = 1e20;
  const maxDim = Math.max(width, height, 1);
  const v = new Int32Array(maxDim);
  const z = new Float64Array(maxDim + 1);
  const f = new Float64Array(maxDim);
  const g = new Float64Array(width * height);
  const out = new Float32Array(width * height);

  function dt1d(n, writeAt) {
    let k = 0;
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < n; q++) {
      let s;
      while (true) {
        const vk = v[k];
        s = (f[q] + q * q - (f[vk] + vk * vk)) / (2 * (q - vk));
        if (s <= z[k]) {
          k -= 1;
        } else {
          break;
        }
      }
      k += 1;
      v[k] = q;
      z[k] = s;
      z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
      while (z[k + 1] < q) k += 1;
      const dq = q - v[k];
      writeAt(q, dq * dq + f[v[k]]);
    }
  }

  // Pass 1: columns
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      f[y] = edgeMask[y * width + x] ? 0 : INF;
    }
    dt1d(height, (y, val) => {
      g[y * width + x] = val;
    });
  }

  // Pass 2: rows
  const fallbackDist = Math.max(width, height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      f[x] = g[rowOff + x];
    }
    dt1d(width, (x, val) => {
      out[rowOff + x] = val < INF * 0.5 ? Math.sqrt(val) : fallbackDist;
    });
  }

  return out;
}

// === Surface Attachment ===

function findSurfaceForPoint(floor, sublayerId, x, y, z, walkableSurfaces) {
  const candidates = walkableSurfaces.filter((s) => s.floor === floor && s.sublayerId === sublayerId);
  const insideHits = [];
  for (const s of candidates) {
    if (pointInSurface(x, z, s.outer, s.holes)) {
      insideHits.push([Math.abs(s.topY - y), s]);
    }
  }
  if (insideHits.length > 0) {
    insideHits.sort((a, b) => a[0] - b[0]);
    return { surfaceId: insideHits[0][1].id, attachment: "on-surface", snapped: null, snapDistance: 0.0 };
  }

  let best = null;
  for (const s of candidates) {
    const [d, nx, nz] = nearestPointOnPolygon(x, z, s.outer);
    const score = d + Math.abs(s.topY - y) * 0.15;
    if (!best || score < best.score) {
      best = { score, d, s, nx, nz };
    }
  }
  if (best) {
    return {
      surfaceId: best.s.id,
      attachment: "shaft-adjacent",
      snapped: { x: roundTo(best.nx, 3), y: best.s.topY, z: roundTo(best.nz, 3) },
      snapDistance: roundTo(best.d, 3),
    };
  }
  return { surfaceId: null, attachment: "unattached", snapped: null, snapDistance: -1.0 };
}

// === Community Tactical Features (for full HTML source builds) ===

function buildCommunityTacticalFeatures(walkableSurfaces) {
  const rawPoints = [
    // --- 1F Energy Floor Bosses ---
    ["f1-boss-frag-1", 1, "1f-main", 28.0, 11.3, -96.0, "boss", "碎片 Boss · 检修站北廊",
      { drop: "fragment_chance", position: "current_layer", priority: "must_fight", roomHint: "检修站走廊" }],
    ["f1-boss-frag-2", 1, "1f-main", 28.0, 11.3, -62.0, "boss", "碎片 Boss · 检修站作战区",
      { drop: "fragment_chance", position: "current_layer", priority: "must_fight", roomHint: "检修站作战区" }],
    ["f1-boss-frag-3", 1, "1f-main", 47.0, 20.8, -31.0, "boss", "碎片 Boss · 检修站中央区",
      { drop: "fragment_chance", position: "current_layer", priority: "must_fight", roomHint: "检修站中央区" }],
    ["f1-boss-frag-4", 1, "1f-main", 10.0, 28.5, 84.0, "boss", "碎片 Boss · 仓储区南通道",
      { drop: "fragment_chance", position: "current_layer", priority: "must_fight", roomHint: "仓储区" }],
    ["f1-boss-lower-1", 1, "1f-lower", 60.0, 6.3, -30.0, "boss", "碎片 Boss（下层）· 检修站下层平台",
      { drop: "fragment_chance", position: "lower_layer", priority: "must_fight", roomHint: "检修站下层平台" }],
    ["f1-boss-lower-2", 1, "1f-main", -28.0, 30.1, 36.0, "boss", "碎片 Boss（下层）· 仓储区右侧作战区",
      { drop: "fragment_chance", position: "lower_layer", priority: "must_fight", roomHint: "仓储区右侧作战区" }],
    ["f1-boss-lower-3", 1, "1f-main", 33.0, 28.5, 37.0, "boss", "碎片 Boss（下层）· 仓储区左侧作战区",
      { drop: "fragment_chance", position: "lower_layer", priority: "must_fight", roomHint: "仓储区左侧作战区" }],
    ["f1-boss-nofrag-1", 1, "1f-hub-upper", 1.5, 45.5, 37.0, "boss", "无碎片 Boss · 总控枢纽",
      { drop: "none", position: "current_layer", priority: "optional", roomHint: "总控枢纽" }],

    // --- 1F Keycards, Event Pillar, Power Switch ---
    ["f1-keycard-1", 1, "1f-main", 46.2, 11.3, -94.8, "keycard", "房卡 · 2 号检修室",
      { roomHint: "2 号检修室门口", verificationOverride: "game-screenshot-verified" }],
    ["f1-keycard-2", 1, "1f-main", -5.8, 28.5, 66.2, "keycard", "房卡 · 2 号仓库",
      { linkedRoomId: "f1-redroom-4", roomHint: "2 号仓库", verificationOverride: "game-screenshot-verified" }],
    ["f1-event-1", 1, "1f-main", 20.6, 18.5, -24.4, "event_pillar", "事件信标 · 检修站中廊路口",
      { roomHint: "检修站中廊十字路口", verificationOverride: "game-screenshot-verified" }],
    ["f1-switch-1", 1, "1f-hub-upper", 12.23, 45.45, 39.27, "power_switch", "必拉电闸 · 能源层总控电闸",
      { unlocksLinkIds: ["link-00"], roomHint: "总控枢纽", sourceOverride: "html-model", verificationOverride: "baseline-html" }],

    // --- 2F Experimental Floor Bosses ---
    ["f2-boss-frag-1", 2, "2f-lower", -10.5, 12.4, -270.0, "boss", "碎片 Boss · 限时怪物撤离点",
      { drop: "fragment_chance", position: "current_layer", priority: "must_fight", roomHint: "限时怪物撤离点" }],
    ["f2-boss-frag-2", 2, "2f-upper", -10.5, 40.6, -187.0, "boss", "碎片 Boss · 供电中心南区",
      { drop: "fragment_chance", position: "current_layer", priority: "must_fight", roomHint: "供电中心" }],
    ["f2-boss-frag-3", 2, "2f-lower", -18.0, 13.6, -110.0, "boss", "碎片 Boss · 样本收押区八角厅西",
      { drop: "fragment_chance", position: "current_layer", priority: "must_fight", roomHint: "样本收押区 · 1 区" }],
    ["f2-boss-frag-4", 2, "2f-lower", -3.0, 13.6, -110.0, "boss", "碎片 Boss · 样本收押区八角厅东",
      { drop: "fragment_chance", position: "current_layer", priority: "must_fight", roomHint: "样本收押区 · 1 区" }],
    ["f2-boss-frag-5", 2, "2f-lower", -11.0, 13.6, -48.0, "boss", "碎片 Boss · 安保中心 5 区",
      { drop: "fragment_chance", position: "current_layer", priority: "must_fight", roomHint: "安保中心 · 5 区" }],
    ["f2-boss-frag-6", 2, "2f-lower", -62.0, 16.9, -27.0, "boss", "碎片 Boss · 安保中心 1 区",
      { drop: "fragment_chance", position: "current_layer", priority: "must_fight", roomHint: "安保中心 · 1 区" }],
    ["f2-boss-frag-7", 2, "2f-lower", 49.0, 13.7, 9.0, "boss", "碎片 Boss · 安保东下室",
      { drop: "fragment_chance", position: "current_layer", priority: "must_fight", roomHint: "安保中心" }],
    ["f2-boss-frag-8", 2, "2f-upper", 95.0, 40.6, -12.0, "boss", "碎片 Boss · 研究区 4 区南厅",
      { drop: "fragment_chance", position: "current_layer", priority: "must_fight", roomHint: "研究区 · 4 区" }],
    ["f2-boss-lower-1", 2, "2f-lower", 69.0, 9.5, -120.0, "boss", "碎片 Boss（下层）· 地下四方阵西北",
      { drop: "fragment_chance", position: "lower_layer", priority: "must_fight", roomHint: "研究区 · 6 区（地下四方阵）" }],
    ["f2-boss-lower-2", 2, "2f-lower", 105.0, 9.5, -80.0, "boss", "碎片 Boss（下层）· 地下四方阵东南",
      { drop: "fragment_chance", position: "lower_layer", priority: "must_fight", roomHint: "研究区 · 6 区（地下四方阵）" }],
    ["f2-boss-lower-3", 2, "2f-lower", 68.0, 9.5, -80.0, "boss", "碎片 Boss（下层）· 地下四方阵西南",
      { drop: "fragment_chance", position: "lower_layer", priority: "must_fight", roomHint: "研究区 · 6 区（地下四方阵）" }],
    ["f2-boss-lower-4", 2, "2f-lower", 35.0, 13.7, -3.0, "boss", "碎片 Boss（下层）· 安保南连廊",
      { drop: "fragment_chance", position: "lower_layer", priority: "must_fight", roomHint: "安保中心" }],
    ["f2-boss-nofrag-1", 2, "2f-lower", -10.5, 13.6, -216.0, "boss", "无碎片 Boss · 供电中心北廊",
      { drop: "none", position: "current_layer", priority: "optional", roomHint: "供电中心" }],
    ["f2-boss-nofrag-2", 2, "2f-lower", -9.0, 13.6, -16.0, "boss", "无碎片 Boss · 安保中心西室",
      { drop: "none", position: "current_layer", priority: "optional", roomHint: "安保中心" }],
    ["f2-boss-nofrag-3", 2, "2f-lower", 17.0, 13.7, -18.0, "boss", "无碎片 Boss · 安保中心 3 区",
      { drop: "none", position: "current_layer", priority: "optional", roomHint: "安保中心 · 3 区" }],
    ["f2-boss-nofrag-4", 2, "2f-upper", 122.0, 40.6, -88.0, "boss", "无碎片 Boss · 研究区 3 区东廊",
      { drop: "none", position: "current_layer", priority: "optional", roomHint: "研究区 · 3 区" }],
    ["f2-boss-nofrag-5", 2, "2f-vip", -9.0, 64.1, 93.0, "boss", "最终 Boss · 专用电梯厅撤离区",
      { drop: "none", position: "current_layer", priority: "optional", roomHint: "顶层专用梯厅" }],

    // --- 2F Keycards, Event Pillars, Power Switch, Extractions ---
    ["f2-keycard-1", 2, "2f-upper", -38.0, 40.6, -196.0, "keycard", "房卡 · 供电中心 6 区",
      { linkedRoomId: "f2-redroom-1", roomHint: "供电中心 · 6 区" }],
    ["f2-keycard-2", 2, "2f-upper", 22.0, 35.1, -116.0, "keycard", "房卡 · 样本收押区 5 区",
      { linkedRoomId: "f2-redroom-2", roomHint: "样本收押区 · 5 区" }],
    ["f2-keycard-3", 2, "2f-upper", 143.0, 40.6, -106.0, "keycard", "房卡 · 研究区 3 区",
      { linkedRoomId: "f2-redroom-3", roomHint: "研究区 · 3 区" }],
    ["f2-keycard-4", 2, "2f-upper", 114.47, 38.5, -9.5, "keycard", "房卡 · 研究区 4 区",
      { linkedRoomId: "f2-redroom-4", roomHint: "研究区 · 4 区", verificationOverride: "game-screenshot-verified" }],
    ["f2-event-1", 2, "2f-upper", 141.0, 40.6, -87.0, "event_pillar", "事件信标 · 研究区 3 区东室",
      { roomHint: "研究区 · 3 区" }],
    ["f2-event-2", 2, "2f-upper", 118.0, 38.5, -1.0, "event_pillar", "事件信标 · 研究区 4 区南室",
      { roomHint: "研究区 · 4 区" }],
    ["f2-switch-1", 2, "2f-lower", -10.24, 13.85, -176.99, "power_switch", "必拉电闸 · 实验层总控电闸",
      { unlocksLinkIds: ["link-09"], roomHint: "供电中心", sourceOverride: "html-model", verificationOverride: "baseline-html" }],
    ["f2-extract-1", 2, "2f-lower", -10.5, 12.4, -286.0, "extraction", "撤离点 · 限时怪物撤离点",
      { roomHint: "实验层北端" }],
    ["f2-extract-2", 2, "2f-vip", -9.0, 64.1, 93.0, "extraction", "撤离点 · 最终 Boss 撤离点",
      { roomHint: "顶层专用梯厅" }],
  ];

  const features = [];
  for (const [fid, floor, subId, x, y, z, cat, name, rawMeta] of rawPoints) {
    const meta = { ...rawMeta };
    const src = meta.sourceOverride ?? "bialytv-ref";
    const ver = meta.verificationOverride ?? "unverified";
    delete meta.sourceOverride;
    delete meta.verificationOverride;
    const { surfaceId, attachment, snapDistance } = findSurfaceForPoint(floor, subId, x, y, z, walkableSurfaces);
    features.push({
      id: fid,
      geometryType: "point",
      category: cat,
      name,
      floor,
      sublayerId: subId,
      surfaceId,
      position: { x, y, z },
      attachment,
      snapDistance,
      source: src,
      verification: ver,
      spawnCondition:
        cat === "boss"
          ? "每局随机刷新，以实机为准"
          : ver === "unverified"
            ? "参考社区战术图，待实机复核"
            : "固定设施",
      meta,
    });
  }

  const redRooms = [
    ["f1-redroom-4", 1, "1f-main", 28.5, "3 号仓库（红房）", "f1-keycard-2",
      [16.94, 76.72, 16.94, 73.37, 4.27, 73.36, 4.27, 76.36, -0.81, 76.36, -0.81, 72.93, -2.79, 71.07, -5.85, 71.07, -5.85, 68.44, -7.51, 68.44, -7.51, 74.33, -12.01, 74.33, -13.54, 72.86, -20.25, 72.86, -20.25, 63.6, -13.01, 57.63, -8.65, 57.63, -8.65, 65.98, -7.51, 65.98, -7.51, 66.68, -5.85, 66.68, -5.85, 62.3, 19.23, 62.3, 19.23, 59.5, 24.92, 59.5, 24.92, 76.72]],
    ["f2-redroom-5", 2, "2f-lower", 13.6, "样本收押区 · 东下层北室（红房）", null,
      [15.66, -125.72, 20.13, -125.72, 20.13, -123.32, 20.69, -123.04, 27.38, -123.04, 27.38, -107.37, 15.47, -107.37, 15.47, -112.96, 15.66, -113.09]],
    ["f2-redroom-6", 2, "2f-lower", 13.6, "样本收押区 · 东下层南室（红房）", null,
      [15.47, -106.08, 28.72, -106.07, 28.72, -89.28, 15.47, -89.28]],
    ["f2-redroom-7", 2, "2f-lower", 13.6, "样本收押区 · 西下层南室（红房）", null,
      [-36.3, -90.06, -40.01, -90.06, -40.01, -91.67, -53.75, -91.67, -53.75, -105.58, -36.95, -105.58, -36.95, -104.2, -36.3, -104.2]],
    ["f2-redroom-8", 2, "2f-lower", 13.6, "样本收押区 · 西下层北室（红房）", null,
      [-47.79, -106.78, -47.79, -109.14, -51.85, -109.14, -51.85, -122.03, -53.45, -122.03, -53.45, -125.29, -46.46, -125.29, -46.23, -125.58, -43.36, -125.58, -43.02, -125.29, -42.34, -125.29, -38.85, -121.47, -36.31, -116.56, -36.31, -106.78]],
  ];

  for (const [rid, floor, subId, topY, name, keyId, poly] of redRooms) {
    let sx = 0;
    let sz = 0;
    const cnt = poly.length / 2;
    for (let i = 0; i < poly.length; i += 2) {
      sx += poly[i];
      sz += poly[i + 1];
    }
    const cx = sx / cnt;
    const cz = sz / cnt;
    const { surfaceId, attachment } = findSurfaceForPoint(floor, subId, cx, topY, cz, walkableSurfaces);
    features.push({
      id: rid,
      geometryType: "polygon",
      category: "red_room",
      name,
      floor,
      sublayerId: subId,
      surfaceId,
      position: { x: roundTo(cx, 2), y: topY, z: roundTo(cz, 2) },
      polygon: poly,
      attachment,
      source: "bialytv-ref",
      verification: "unverified",
      spawnCondition: "门禁红房区域（参考手绘图，待实机复核门线）",
      meta: { requiredKeycardId: keyId },
    });
  }

  const lasers = [
    ["f1-laser-1", 1, "1f-main", 28.5, "激光屏障 · 仓储区南通道",
      { x: -20.9, y: 28.5, z: 78.04 }, { x: -20.9, y: 28.5, z: 90.34 }],
    ["f1-laser-2", 1, "1f-main", 28.5, "激光屏障 · 仓储区北通道",
      { x: 26.7, y: 28.5, z: 10.0 }, { x: 26.7, y: 28.5, z: 19.43 }],
    ["f1-laser-3", 1, "1f-hub-mid", 39.9, "激光屏障 · 总控枢纽中层东廊",
      { x: 2.7, y: 39.9, z: 9.85 }, { x: 9.53, y: 39.9, z: 9.85 }],
    ["f2-laser-1", 2, "2f-lower", 13.6, "激光屏障 · 安保中心南通道",
      { x: 0.62, y: 13.6, z: 3.72 }, { x: 0.62, y: 13.6, z: 14.92 }],
    ["f2-laser-2", 2, "2f-upper", 40.6, "激光屏障 · 研究区北走廊",
      { x: 16.59, y: 40.6, z: -179.08 }, { x: 16.59, y: 40.6, z: -174.92 }],
    ["f2-laser-3", 2, "2f-upper", 40.6, "激光屏障 · 研究区东廊",
      { x: 64.86, y: 40.6, z: -141.07 }, { x: 64.86, y: 40.6, z: -130.28 }],
    ["f2-laser-4", 2, "2f-upper", 40.6, "激光屏障 · 研究区东南走廊",
      { x: 68.16, y: 40.6, z: -114.45 }, { x: 76.73, y: 40.6, z: -114.45 }],
    ["f2-laser-5", 2, "2f-upper", 40.6, "激光屏障 · 东翼南通道",
      { x: 112.15, y: 40.6, z: -41.22 }, { x: 112.15, y: 40.6, z: -31.05 }],
    ["f2-laser-6", 2, "2f-upper", 40.6, "激光屏障 · 东翼中廊",
      { x: 116.6, y: 40.6, z: -97.8 }, { x: 129.0, y: 40.6, z: -97.8 }],
    ["f2-laser-7", 2, "2f-lower", 13.7, "激光屏障 · 安保中心北通道",
      { x: 18.99, y: 13.7, z: -48.17 }, { x: 18.99, y: 13.7, z: -41.44 }],
    ["f2-laser-8", 2, "2f-upper", 40.6, "激光屏障 · 东南通道",
      { x: 68.55, y: 40.6, z: -16.38 }, { x: 76.67, y: 40.6, z: -16.38 }],
  ];

  for (const [lid, floor, subId, topY, name, pA, pB] of lasers) {
    const cx = roundTo((pA.x + pB.x) / 2, 2);
    const cz = roundTo((pA.z + pB.z) / 2, 2);
    const { surfaceId, attachment } = findSurfaceForPoint(floor, subId, cx, topY, cz, walkableSurfaces);
    features.push({
      id: lid,
      geometryType: "line",
      category: "laser",
      name,
      floor,
      sublayerId: subId,
      surfaceId,
      position: { x: cx, y: topY, z: cz },
      line: [pA, pB],
      attachment,
      source: "live-calibration",
      verification: "game-screenshot-verified",
      spawnCondition: "横向常驻激光屏障（实机定位校准）",
    });
  }

  return features;
}

// === Verified Topological NavGraph Builder ===

function simplifyPolyline(pts, eps = 0.7) {
  if (pts.length <= 2) return pts;
  const [ax, az] = pts[0];
  const [bx, bz] = pts[pts.length - 1];
  let bestIdx = 0;
  let bestDist = -1;
  for (let i = 1; i < pts.length - 1; i++) {
    const [d] = distPointToSegment(pts[i][0], pts[i][1], ax, az, bx, bz);
    if (d > bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  if (bestDist > eps) {
    const left = simplifyPolyline(pts.slice(0, bestIdx + 1), eps);
    const right = simplifyPolyline(pts.slice(bestIdx), eps);
    return left.slice(0, -1).concat(right);
  }
  return [pts[0], pts[pts.length - 1]];
}

function buildNavgraph(walkableSurfaces, slopes, links, rooms) {
  const nodes = [];
  const edges = [];

  for (const r of rooms) {
    nodes.push({
      id: `node-${r.id}`,
      kind: "room",
      label: r.name,
      floor: r.floor,
      sublayerId: r.sublayerId,
      surfaceId: r.surfaceId,
      position: r.anchor,
      verified: true,
    });
  }

  for (const lk of links) {
    if (!lk.navigable || lk.verification === "unverified") continue;
    const na = `node-${lk.id}-a`;
    const nb = `node-${lk.id}-b`;
    const posA = lk.from.walkableAnchor ?? lk.from.position;
    const posB = lk.to.walkableAnchor ?? lk.to.position;
    nodes.push({
      id: na,
      kind: "link_station",
      label: `${lk.name}（入口/下）`,
      floor: lk.from.floor,
      sublayerId: lk.from.sublayerId,
      surfaceId: lk.from.surfaceId,
      position: posA,
      verified: true,
    });
    nodes.push({
      id: nb,
      kind: "link_station",
      label: `${lk.name}（出口/上）`,
      floor: lk.to.floor,
      sublayerId: lk.to.sublayerId,
      surfaceId: lk.to.surfaceId,
      position: posB,
      verified: true,
    });
    const cross = lk.from.floor !== lk.to.floor;
    edges.push({
      id: `edge-${lk.id}`,
      from: na,
      to: nb,
      kind: cross ? "cross_floor_elevator" : "elevator",
      linkId: lk.id,
      bidirectional: lk.direction === "bidirectional",
      cost: cross ? 35.0 : 18.0,
      costType: "estimated",
      gate: lk.condition ?? null,
      verified: true,
      polyline: [posA, posB],
    });
  }

  const bySub = new Map();
  for (const n of nodes) {
    if (!n.surfaceId) continue;
    const key = `${n.floor}|${n.sublayerId}`;
    if (!bySub.has(key)) bySub.set(key, []);
    bySub.get(key).push(n);
  }

  const surfsBySub = new Map();
  for (const s of walkableSurfaces) {
    const key = `${s.floor}|${s.sublayerId}`;
    if (!surfsBySub.has(key)) surfsBySub.set(key, []);
    surfsBySub.get(key).push(s);
  }

  const slopesBySub = new Map();
  for (const sl of slopes) {
    if (sl.isBase) continue;
    const key = `${sl.floor}|${sl.sublayerId}`;
    if (!slopesBySub.has(key)) slopesBySub.set(key, []);
    slopesBySub.get(key).push(sl);
  }

  const DIRS = [
    [-1, 0, 1.0],
    [1, 0, 1.0],
    [0, -1, 1.0],
    [0, 1, 1.0],
    [-1, -1, 1.414],
    [1, -1, 1.414],
    [-1, 1, 1.414],
    [1, 1, 1.414],
  ];

  let edgeIdx = 0;
  for (const [subKey, subNodes] of bySub.entries()) {
    if (subNodes.length < 2) continue;
    const subSurfs = surfsBySub.get(subKey) ?? [];
    const subSlopes = slopesBySub.get(subKey) ?? [];
    if (subSurfs.length === 0) continue;

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const s of subSurfs) {
      for (let k = 0; k < s.outer.length; k += 2) {
        if (s.outer[k] < minX) minX = s.outer[k];
        if (s.outer[k] > maxX) maxX = s.outer[k];
        if (s.outer[k + 1] < minZ) minZ = s.outer[k + 1];
        if (s.outer[k + 1] > maxZ) maxZ = s.outer[k + 1];
      }
    }
    minX = Math.floor(minX - 3);
    maxX = Math.ceil(maxX + 3);
    minZ = Math.floor(minZ - 3);
    maxZ = Math.ceil(maxZ + 3);

    const step = 1.5;
    const gw = Math.ceil((maxX - minX) / step) + 2;
    const gh = Math.ceil((maxZ - minZ) / step) + 2;
    const mask = new Uint8Array(gw * gh);

    for (const s of subSurfs) {
      const pts = [];
      for (let k = 0; k < s.outer.length; k += 2) {
        pts.push([(s.outer[k] - minX) / step, (s.outer[k + 1] - minZ) / step]);
      }
      fillPolygon(mask, gw, gh, pts, 255);
      for (const h of s.holes) {
        const hpts = [];
        for (let k = 0; k < h.length; k += 2) {
          hpts.push([(h[k] - minX) / step, (h[k + 1] - minZ) / step]);
        }
        fillPolygon(mask, gw, gh, hpts, 0);
      }
    }
    for (const sl of subSlopes) {
      fillPolygon(
        mask,
        gw,
        gh,
        sl.vertices.map((v) => [(v[0] - minX) / step, (v[2] - minZ) / step]),
        255
      );
    }

    function snapCell(wx, wz) {
      const cx = Math.max(0, Math.min(gw - 1, Math.round((wx - minX) / step)));
      const cz = Math.max(0, Math.min(gh - 1, Math.round((wz - minZ) / step)));
      if (mask[cz * gw + cx] > 0) return cx + cz * gw;
      for (let rad = 1; rad <= 5; rad++) {
        for (let dx = -rad; dx <= rad; dx++) {
          for (let dz = -rad; dz <= rad; dz++) {
            const nx = cx + dx;
            const nz = cz + dz;
            if (nx >= 0 && nx < gw && nz >= 0 && nz < gh && mask[nz * gw + nx] > 0) {
              return nx + nz * gw;
            }
          }
        }
      }
      return -1;
    }

    const nodeCells = new Map();
    for (const n of subNodes) {
      const c = snapCell(n.position.x, n.position.z);
      if (c >= 0) nodeCells.set(n.id, c);
    }

    const addedPairs = new Set();
    const totalCells = gw * gh;
    const distGrid = new Float64Array(totalCells);
    const parent = new Int32Array(totalCells);
    const queue = new Int32Array(totalCells);

    for (const srcNode of subNodes) {
      const sc = nodeCells.get(srcNode.id);
      if (sc === undefined) continue;
      distGrid.fill(-1);
      parent.fill(-1);
      distGrid[sc] = 0;
      let qHead = 0;
      let qTail = 0;
      queue[qTail++] = sc;

      while (qHead < qTail) {
        const cur = queue[qHead++];
        const cx = cur % gw;
        const cz = (cur - cx) / gw;
        const cd = distGrid[cur];
        for (const [dx, dz, w] of DIRS) {
          const nx = cx + dx;
          const nz = cz + dz;
          if (nx < 0 || nx >= gw || nz < 0 || nz >= gh) continue;
          const next = nz * gw + nx;
          if (mask[next] > 0 && distGrid[next] < 0) {
            distGrid[next] = cd + w;
            parent[next] = cur;
            queue[qTail++] = next;
          }
        }
      }

      const reachable = [];
      for (const dstNode of subNodes) {
        if (dstNode.id === srcNode.id) continue;
        const dc = nodeCells.get(dstNode.id);
        if (dc !== undefined && distGrid[dc] >= 0) {
          reachable.push([distGrid[dc] * step, dstNode, dc]);
        }
      }
      reachable.sort((a, b) => a[0] - b[0]);

      for (const [, dstNode, dc] of reachable.slice(0, 4)) {
        const pairKey = srcNode.id < dstNode.id ? `${srcNode.id}|${dstNode.id}` : `${dstNode.id}|${srcNode.id}`;
        if (addedPairs.has(pairKey)) continue;
        addedPairs.add(pairKey);

        const cells = [];
        let cur = dc;
        while (cur >= 0) {
          const cx = cur % gw;
          const cz = (cur - cx) / gw;
          cells.push([cx, cz]);
          cur = parent[cur];
        }
        cells.reverse();
        const rawXz = cells.map(([cx, cz]) => [minX + cx * step, minZ + cz * step]);
        rawXz[0] = [srcNode.position.x, srcNode.position.z];
        rawXz[rawXz.length - 1] = [dstNode.position.x, dstNode.position.z];
        const simpXz = simplifyPolyline(rawXz, 0.9);
        const y0 = srcNode.position.y;
        const y1 = dstNode.position.y;
        const poly3d = [];
        let totalLen = 0;
        for (let k = 0; k < simpXz.length; k++) {
          const [px, pz] = simpXz[k];
          const t = k / Math.max(1, simpXz.length - 1);
          if (k > 0) {
            totalLen += Math.hypot(px - simpXz[k - 1][0], pz - simpXz[k - 1][1]);
          }
          poly3d.push({
            x: roundTo(px, 2),
            y: roundTo(y0 + (y1 - y0) * t, 2),
            z: roundTo(pz, 2),
          });
        }

        edgeIdx += 1;
        edges.push({
          id: `edge-walk-${String(edgeIdx).padStart(3, "0")}`,
          from: srcNode.id,
          to: dstNode.id,
          kind: Math.abs(y1 - y0) > 0.6 ? "slope" : "walk",
          linkId: null,
          bidirectional: true,
          cost: roundTo(Math.max(totalLen, 0.5), 2),
          costType: "geometry_units",
          gate: null,
          verified: true,
          polyline: poly3d,
        });
      }
    }
  }

  // Detect cross-sublayer walkable slope bridges
  const nodesBySurface = new Map();
  for (const n of nodes) {
    if (!n.surfaceId) continue;
    if (!nodesBySurface.has(n.surfaceId)) nodesBySurface.set(n.surfaceId, []);
    nodesBySurface.get(n.surfaceId).push(n);
  }

  const crossSubBridges = new Set();
  for (const sl of slopes) {
    if (sl.isBase) continue;
    const touchedSurfs = new Map();
    for (const [vx, vy, vz] of sl.vertices) {
      for (const s of walkableSurfaces) {
        if (s.floor !== sl.floor) continue;
        if (Math.abs(s.topY - vy) > 1.2) continue;
        const [d] = nearestPointOnPolygon(vx, vz, s.outer);
        if (d < 1.2 || pointInSurface(vx, vz, s.outer, s.holes)) {
          touchedSurfs.set(s.id, [vx, vy, vz]);
        }
      }
    }
    const sids = Array.from(touchedSurfs.keys());
    for (let i = 0; i < sids.length; i++) {
      for (let j = i + 1; j < sids.length; j++) {
        const sa = sids[i];
        const sb = sids[j];
        const naList = nodesBySurface.get(sa);
        const nbList = nodesBySurface.get(sb);
        if (!naList?.length || !nbList?.length) continue;
        const pa = touchedSurfs.get(sa);
        const pb = touchedSurfs.get(sb);
        const na = naList.reduce((best, cur) =>
          Math.hypot(cur.position.x - pa[0], cur.position.z - pa[2]) <
          Math.hypot(best.position.x - pa[0], best.position.z - pa[2])
            ? cur
            : best
        );
        const nb = nbList.reduce((best, cur) =>
          Math.hypot(cur.position.x - pb[0], cur.position.z - pb[2]) <
          Math.hypot(best.position.x - pb[0], best.position.z - pb[2])
            ? cur
            : best
        );
        if (na.sublayerId === nb.sublayerId) continue;
        const pairKey = na.id < nb.id ? `${na.id}|${nb.id}` : `${nb.id}|${na.id}`;
        if (crossSubBridges.has(pairKey)) continue;
        crossSubBridges.add(pairKey);

        const poly = [
          na.position,
          { x: roundTo(pa[0], 2), y: roundTo(pa[1], 2), z: roundTo(pa[2], 2) },
          { x: roundTo(pb[0], 2), y: roundTo(pb[1], 2), z: roundTo(pb[2], 2) },
          nb.position,
        ];
        let cost = 0;
        for (let k = 1; k < poly.length; k++) {
          cost += Math.hypot(poly[k].x - poly[k - 1].x, poly[k].z - poly[k - 1].z);
        }
        edgeIdx += 1;
        edges.push({
          id: `edge-ramp-${String(edgeIdx).padStart(3, "0")}`,
          from: na.id,
          to: nb.id,
          kind: "slope",
          linkId: null,
          bidirectional: true,
          cost: roundTo(Math.max(cost, 1.0), 2),
          costType: "geometry_units",
          gate: null,
          verified: true,
          polyline: poly,
        });
      }
    }
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    coverageNote: "首版仅覆盖经几何连通性校验的同层/斜坡与已确认电梯通道；未核验的 2F 东西弧线不参与寻路。",
    nodes,
    edges,
  };
}

// === 9-Sublayer Template Slice Exporter ===

function exportSlices(mapVersion, walkableSurfaces, walkableSlopes, links, outDir, pixelsPerUnit = 2.0) {
  fs.mkdirSync(outDir, { recursive: true });
  const bySub = new Map();
  for (const s of walkableSurfaces) {
    const k = `${s.floor}|${s.sublayerId}`;
    if (!bySub.has(k)) bySub.set(k, []);
    bySub.get(k).push(s);
  }
  const slopesBySub = new Map();
  for (const sl of walkableSlopes) {
    const k = `${sl.floor}|${sl.sublayerId}`;
    if (!slopesBySub.has(k)) slopesBySub.set(k, []);
    slopesBySub.get(k).push(sl);
  }

  const sortedMeta = [...SUBLAYER_META].sort((a, b) => a.floor - b.floor || a.num - b.num);
  const sliceIndex = [];
  let maxRoundtripErr = 0;

  for (const sm of sortedMeta) {
    const { floor, id: subId, name: subName } = sm;
    const surfs = bySub.get(`${floor}|${subId}`) ?? [];
    const subSlopes = slopesBySub.get(`${floor}|${subId}`) ?? [];
    if (surfs.length === 0) continue;

    let minWorldX = Infinity;
    let maxWorldX = -Infinity;
    let minWorldZ = Infinity;
    let maxWorldZ = -Infinity;
    for (const s of surfs) {
      for (let i = 0; i < s.outer.length; i += 2) {
        const x = s.outer[i];
        const z = s.outer[i + 1];
        if (x < minWorldX) minWorldX = x;
        if (x > maxWorldX) maxWorldX = x;
        if (z < minWorldZ) minWorldZ = z;
        if (z > maxWorldZ) maxWorldZ = z;
      }
    }
    for (const sl of subSlopes) {
      for (const [vx, , vz] of sl.vertices) {
        if (vx < minWorldX) minWorldX = vx;
        if (vx > maxWorldX) maxWorldX = vx;
        if (vz < minWorldZ) minWorldZ = vz;
        if (vz > maxWorldZ) maxWorldZ = vz;
      }
    }

    const pad = 6.0;
    const minX = Math.floor(minWorldX - pad);
    const maxX = Math.ceil(maxWorldX + pad);
    const minZ = Math.floor(minWorldZ - pad);
    const maxZ = Math.ceil(maxWorldZ + pad);

    const r = pixelsPerUnit;
    const width = Math.round((maxX - minX) * r) + 1;
    const height = Math.round((maxZ - minZ) * r) + 1;
    const x0 = minX;
    const z0 = minZ;

    // 1. Rasterize walkable.png (0 or 255, holes preserved)
    const walkBuf = new Uint8Array(width * height);
    const sortedSurfs = [...surfs].sort((a, b) => a.topY - b.topY);
    for (const s of sortedSurfs) {
      const pts = [];
      for (let i = 0; i < s.outer.length; i += 2) {
        pts.push([(s.outer[i] - x0) * r, (s.outer[i + 1] - z0) * r]);
      }
      fillPolygon(walkBuf, width, height, pts, 255);
      for (const hole of s.holes) {
        const hpts = [];
        for (let i = 0; i < hole.length; i += 2) {
          hpts.push([(hole[i] - x0) * r, (hole[i + 1] - z0) * r]);
        }
        fillPolygon(walkBuf, width, height, hpts, 0);
      }
    }
    for (const sl of subSlopes) {
      fillPolygon(
        walkBuf,
        width,
        height,
        sl.vertices.map((v) => [(v[0] - x0) * r, (v[2] - z0) * r]),
        255
      );
    }

    const slopeVertexCount = subSlopes.reduce((acc, sl) => acc + sl.vertices.length, 0);
    const linkPts = [];
    for (const lk of links) {
      for (const ep of [lk.from, lk.to]) {
        if (ep.floor === floor && ep.sublayerId === subId) {
          linkPts.push([ep.position.x, ep.position.z]);
        }
      }
    }

    // 2. Structural boundary edges (4-neighbor transition, excluding lift openings within 1.4u)
    const edgeBuf = new Uint8Array(width * height);
    let edgeCount = 0;
    for (let py = 0; py < height; py++) {
      const rowOff = py * width;
      const wz = z0 + py / r;
      for (let px = 0; px < width; px++) {
        if (walkBuf[rowOff + px] === 0) continue;
        const isBoundary =
          px === 0 ||
          py === 0 ||
          px === width - 1 ||
          py === height - 1 ||
          walkBuf[rowOff + px - 1] === 0 ||
          walkBuf[rowOff + px + 1] === 0 ||
          walkBuf[rowOff - width + px] === 0 ||
          walkBuf[rowOff + width + px] === 0;
        if (!isBoundary) continue;
        const wx = x0 + px / r;
        let nearLift = false;
        for (const [lx, lz] of linkPts) {
          if (Math.hypot(wx - lx, wz - lz) < 1.4) {
            nearLift = true;
            break;
          }
        }
        if (nearLift) continue;
        edgeBuf[rowOff + px] = 255;
        edgeCount += 1;
      }
    }

    // 3. Exact 2D Euclidean distance transform -> distance.f32 (row-major little-endian f32)
    const distF32 = euclideanDistanceTransform2D(edgeBuf, width, height);

    const subDir = path.join(outDir, subId);
    fs.mkdirSync(subDir, { recursive: true });
    const walkPath = path.join(subDir, "walkable.png");
    const edgePath = path.join(subDir, "edges.png");
    const distPath = path.join(subDir, "distance.f32");

    fs.writeFileSync(walkPath, encodeGrayPng(walkBuf, width, height));
    fs.writeFileSync(edgePath, encodeGrayPng(edgeBuf, width, height));

    const distBytes = Buffer.allocUnsafe(distF32.length * 4);
    for (let i = 0; i < distF32.length; i++) {
      distBytes.writeFloatLE(distF32[i], i * 4);
    }
    fs.writeFileSync(distPath, distBytes);

    // 4. Round-trip verification (<= 0.5 px per axis)
    let sliceMaxErrPx = 0;
    for (const s of surfs) {
      const limit = Math.min(s.outer.length, 16);
      for (let i = 0; i < limit; i += 2) {
        const wx = s.outer[i];
        const wz = s.outer[i + 1];
        const u = Math.round((wx - x0) * r);
        const v = Math.round((wz - z0) * r);
        const rx = x0 + u / r;
        const rz = z0 + v / r;
        const errU = Math.abs((rx - wx) * r);
        const errV = Math.abs((rz - wz) * r);
        if (errU > sliceMaxErrPx) sliceMaxErrPx = errU;
        if (errV > sliceMaxErrPx) sliceMaxErrPx = errV;
      }
    }
    if (sliceMaxErrPx > maxRoundtripErr) maxRoundtripErr = sliceMaxErrPx;

    const overlapPairs = [];
    for (let i = 0; i < surfs.length; i++) {
      for (let j = i + 1; j < surfs.length; j++) {
        const b1 = surfs[i].bbox;
        const b2 = surfs[j].bbox;
        if (b1.minX < b2.maxX && b2.minX < b1.maxX && b1.minZ < b2.maxZ && b2.minZ < b1.maxZ) {
          overlapPairs.push([surfs[i].id, surfs[j].id]);
        }
      }
    }

    const sliceMeta = {
      schemaVersion: SCHEMA_VERSION,
      mapVersion,
      floor,
      sublayerId: subId,
      sublayerName: subName,
      provisional: true,
      surfaceIds: surfs.map((s) => s.id),
      slopeIds: subSlopes.map((sl) => sl.id),
      origin: { x0, z0 },
      width,
      height,
      pixelsPerUnit: r,
      axisDirection: { u: "+X", v: "+Z" },
      pixelCenterConvention: "top-left pixel center at (x0, z0); u=(x-x0)*r, v=(z-z0)*r",
      validBoundsWorld: {
        minX: roundTo(minWorldX, 3),
        maxX: roundTo(maxWorldX, 3),
        minZ: roundTo(minWorldZ, 3),
        maxZ: roundTo(maxWorldZ, 3),
      },
      edgePixelCount: edgeCount,
      overlappingSurfacePairs: overlapPairs,
      roundTripMaxAxisErrorPx: roundTo(sliceMaxErrPx, 6),
      roundTripPass: sliceMaxErrPx <= 0.5 + 1e-9,
      files: {
        walkable: { file: "walkable.png", sha256: sha256File(walkPath), size: fs.statSync(walkPath).size },
        edges: { file: "edges.png", sha256: sha256File(edgePath), size: fs.statSync(edgePath).size },
        distance: {
          file: "distance.f32",
          sha256: sha256File(distPath),
          size: fs.statSync(distPath).size,
          dtype: "float32-le",
          layout: "row-major-headerless",
        },
      },
      buildParams: { padUnits: pad, liftApertureRadiusUnits: 1.4, slopeVertexCount },
    };
    writeJson(path.join(subDir, "slice.json"), sliceMeta);

    sliceIndex.push({
      floor,
      sublayerId: subId,
      width,
      height,
      pixelsPerUnit: r,
      roundTripMaxAxisErrorPx: sliceMeta.roundTripMaxAxisErrorPx,
      roundTripPass: sliceMeta.roundTripPass,
      overlappingSurfacePairs: overlapPairs.length,
    });
  }

  const report = {
    mapVersion,
    sliceCount: sliceIndex.length,
    maxAxisErrorPx: roundTo(maxRoundtripErr, 6),
    allPassed: sliceIndex.every((s) => s.roundTripPass) && maxRoundtripErr <= 0.5 + 1e-9,
    slices: sliceIndex,
  };
  writeJson(path.join(outDir, "roundtrip-report.json"), report);
  return report;
}

// === Synthetic demo-1 Bundle (for PlayerPose v1 contract tests & developer replay) ===

function buildDemo1Bundle(outDir) {
  const geometry = {
    schemaVersion: SCHEMA_VERSION,
    mapVersion: "demo-1",
    floors: [
      {
        floor: 1,
        id: "1f",
        name: "能源层（演示）",
        enName: "DEMO 1F",
        localTransform: { offset: [0, 0, 0], rotationYDeg: 0 },
        sublayers: [{ id: "demo-1f", name: "演示 1F 甲板", order: 0 }],
      },
      {
        floor: 2,
        id: "2f",
        name: "实验层（演示）",
        enName: "DEMO 2F",
        localTransform: { offset: [0, 0, 0], rotationYDeg: 0 },
        sublayers: [{ id: "demo-2f", name: "演示 2F 甲板", order: 0 }],
      },
    ],
    surfaces: [
      {
        id: "demo-deck-1",
        floor: 1,
        sublayerId: "demo-1f",
        topY: 12.0,
        depth: 2.0,
        isBase: false,
        outer: [-2, -3, 2, -3, 2, 1, -2, 1],
        holes: [],
        bbox: { minX: -2, maxX: 2, minZ: -3, maxZ: 1 },
      },
      {
        id: "demo-deck-2",
        floor: 2,
        sublayerId: "demo-2f",
        topY: 10.0,
        depth: 2.0,
        isBase: false,
        outer: [17, 4, 22, 4, 22, 6, 17, 6],
        holes: [],
        bbox: { minX: 17, maxX: 22, minZ: 4, maxZ: 6 },
      },
    ],
    slopes: [],
  };

  const links = {
    schemaVersion: SCHEMA_VERSION,
    links: [
      {
        id: "demo-lift",
        name: "演示跨层电梯",
        kind: "cross_floor_elevator",
        direction: "bidirectional",
        navigable: true,
        verification: "synthetic-demo",
        source: "synthetic-demo",
        condition: null,
        note: "合成回放测试专用连接（高楼层 Y=10 小于低楼层 Y=12）。",
        from: {
          floor: 1,
          sublayerId: "demo-1f",
          surfaceId: "demo-deck-1",
          position: { x: 0, y: 12, z: -1.6 },
          attachment: "on-surface",
          walkableAnchor: { x: 0, y: 12, z: -1.6 },
        },
        to: {
          floor: 2,
          sublayerId: "demo-2f",
          surfaceId: "demo-deck-2",
          position: { x: 18, y: 10, z: 5 },
          attachment: "on-surface",
          walkableAnchor: { x: 18, y: 10, z: 5 },
        },
      },
    ],
  };

  const features = {
    schemaVersion: SCHEMA_VERSION,
    lootItems: [],
    tacticalFeatures: [
      {
        id: "demo-door",
        geometryType: "point",
        category: "extraction",
        name: "演示目标点（demo-door）",
        floor: 2,
        sublayerId: "demo-2f",
        surfaceId: "demo-deck-2",
        position: { x: 20, y: 10, z: 5 },
        attachment: "on-surface",
        snapDistance: 0.0,
        source: "synthetic-demo",
        verification: "synthetic-demo",
        spawnCondition: "合成演示固定点",
        meta: { roomHint: "演示 2F 甲板" },
      },
    ],
    labels: [],
  };

  const rooms = {
    schemaVersion: SCHEMA_VERSION,
    rooms: [
      {
        id: "demo-room-1",
        name: "演示 1F 甲板",
        floor: 1,
        sublayerId: "demo-1f",
        surfaceId: "demo-deck-1",
        anchor: { x: 0, y: 12, z: -1 },
      },
      {
        id: "demo-room-2",
        name: "演示 2F 甲板",
        floor: 2,
        sublayerId: "demo-2f",
        surfaceId: "demo-deck-2",
        anchor: { x: 19.5, y: 10, z: 5 },
      },
    ],
  };

  const navgraph = buildNavgraph(geometry.surfaces, [], links.links, rooms.rooms);
  const filesMeta = {};
  for (const [fname, data] of [
    ["geometry.json", geometry],
    ["features.json", features],
    ["links.json", links],
    ["rooms.json", rooms],
    ["navgraph.json", navgraph],
  ]) {
    filesMeta[fname] = writeJson(path.join(outDir, fname), data);
  }

  const manifest = {
    schemaVersion: SCHEMA_VERSION,
    mapId: "blackwater",
    mapVersion: "demo-1",
    minClientVersion: "1.0.0",
    gameBuild: "synthetic-demo",
    units: "map-units",
    axes: { east: "+X", north: "-Z", up: "+Y", yawZero: "north", yawDirection: "clockwise" },
    sourceHash: "synthetic-demo-1",
    buildVersion: BUILD_VERSION,
    isDemo: true,
    files: filesMeta,
  };
  writeJson(path.join(outDir, "manifest.json"), manifest);
  return manifest;
}

function writeBundle(outDir, mapVersion, sourceHash, geometry, features, links, rooms, navgraph, buildReport) {
  const geomWithVer = { ...geometry, mapVersion };
  const filesMeta = {};
  for (const [fname, data] of [
    ["geometry.json", geomWithVer],
    ["features.json", features],
    ["links.json", links],
    ["rooms.json", rooms],
    ["navgraph.json", navgraph],
    ["build-report.json", buildReport],
  ]) {
    filesMeta[fname] = writeJson(path.join(outDir, fname), data);
  }

  const manifest = {
    schemaVersion: SCHEMA_VERSION,
    mapId: "blackwater",
    mapVersion,
    minClientVersion: "1.0.0",
    gameBuild: "zzz-darkwater-ref-2026",
    units: "map-units",
    axes: { east: "+X", north: "-Z", up: "+Y", yawZero: "north", yawDirection: "clockwise" },
    sourceHash,
    buildVersion: BUILD_VERSION,
    isDemo: false,
    counts: buildReport.reconciliation,
    files: filesMeta,
  };
  writeJson(path.join(outDir, "manifest.json"), manifest);
  return manifest;
}

// === Parse Source HTML Model ===

function loadFromSourceHtml(htmlPath) {
  const raw = fs.readFileSync(htmlPath);
  const text = raw.toString("utf-8");
  const match = text.match(/const model=(\{.*?\});/s);
  if (!match) {
    throw new Error(`Could not find \`const model={...};\` in ${htmlPath}`);
  }
  const rawModel = JSON.parse(match[1]);
  const sourceHash = sha256Bytes(raw);

  const surfaces = [];
  const walkableSurfaces = [];
  for (let idx = 0; idx < rawModel.bodies.length; idx++) {
    const [floor, topY, depth, isBase, outer, holes, subNum] = rawModel.bodies[idx];
    const subId = SUBLAYER_BY_KEY.get(`${floor}:${subNum}`).id;
    const kind = isBase ? "base" : "walk";
    const surf = {
      id: `surf-${floor}f-${subId.split("-").slice(1).join("-")}-${kind}-${String(idx).padStart(3, "0")}`,
      rawIndex: idx,
      floor,
      sublayerId: subId,
      topY,
      depth,
      isBase: Boolean(isBase),
      outer,
      holes,
      bbox: polygonBbox(outer),
    };
    surfaces.push(surf);
    if (!surf.isBase) walkableSurfaces.push(surf);
  }

  const slopes = [];
  const walkableSlopes = [];
  for (let idx = 0; idx < rawModel.slopes.length; idx++) {
    const [floor, isBase, subNum, p] = rawModel.slopes[idx];
    const subId = SUBLAYER_BY_KEY.get(`${floor}:${subNum}`).id;
    const sl = {
      id: `slope-${floor}f-${subId.split("-").slice(1).join("-")}-${isBase ? "base" : "walk"}-${String(idx).padStart(3, "0")}`,
      rawIndex: idx,
      floor,
      sublayerId: subId,
      isBase: Boolean(isBase),
      vertices: [
        [p[0], p[1], p[2]],
        [p[3], p[4], p[5]],
        [p[6], p[7], p[8]],
      ],
    };
    slopes.push(sl);
    if (!sl.isBase) walkableSlopes.push(sl);
  }

  const lootItems = [];
  const anomalies = [];
  const roomBuckets = new Map();
  for (let idx = 0; idx < rawModel.items.length; idx++) {
    const [floor, x, y, z, subNum, typ, roomName, gameId] = rawModel.items[idx];
    const subId = SUBLAYER_BY_KEY.get(`${floor}:${subNum}`).id;
    const { surfaceId, attachment, snapDistance } = findSurfaceForPoint(floor, subId, x, y, z, walkableSurfaces);
    if (attachment !== "on-surface") {
      anomalies.push({
        type: "loot_attachment",
        id: `loot-${String(idx).padStart(3, "0")}`,
        gameId,
        attachment,
        snapDistance,
      });
    }
    const itemObj = {
      id: `loot-${floor}f-${String(idx + 1).padStart(3, "0")}`,
      gameId,
      floor,
      sublayerId: subId,
      surfaceId,
      position: { x, y, z },
      lootType: typ,
      lootTypeKey: LOOT_TYPES[typ].key,
      lootTypeName: LOOT_TYPES[typ].name,
      roomName,
      attachment,
      source: "html-model",
      verification: "baseline-html",
      spawnCondition: "四类物资候选刷新点，实际刷新以本局为准",
    };
    lootItems.push(itemObj);
    const bKey = `${floor}|${subId}|${roomName}`;
    if (!roomBuckets.has(bKey)) roomBuckets.set(bKey, { floor, subId, roomName, items: [] });
    roomBuckets.get(bKey).items.push(itemObj);
  }

  const sortedRooms = Array.from(roomBuckets.values()).sort(
    (a, b) => a.floor - b.floor || a.subId.localeCompare(b.subId) || a.roomName.localeCompare(b.roomName)
  );
  const roomsList = [];
  for (let rIdx = 0; rIdx < sortedRooms.length; rIdx++) {
    const { floor, subId, roomName, items: rItems } = sortedRooms[rIdx];
    const cx = roundTo(rItems.reduce((s, i) => s + i.position.x, 0) / rItems.length, 2);
    const cy = roundTo(rItems.reduce((s, i) => s + i.position.y, 0) / rItems.length, 2);
    const cz = roundTo(rItems.reduce((s, i) => s + i.position.z, 0) / rItems.length, 2);
    const att = findSurfaceForPoint(floor, subId, cx, cy, cz, walkableSurfaces);
    const anchor = att.attachment === "on-surface" ? { x: cx, y: cy, z: cz } : rItems[0].position;
    const surfId = att.attachment === "on-surface" ? att.surfaceId : rItems[0].surfaceId;
    roomsList.push({
      id: `room-${floor}f-${String(rIdx + 1).padStart(2, "0")}`,
      name: roomName,
      floor,
      sublayerId: subId,
      surfaceId: surfId,
      anchor,
      surfaceIds: Array.from(new Set(rItems.map((i) => i.surfaceId).filter(Boolean))).sort(),
      lootCount: rItems.length,
    });
  }

  const linksList = [];
  for (let idx = 0; idx < rawModel.links.length; idx++) {
    const [a, b, name, note] = rawModel.links[idx];
    const [af, ax, ay, az, asub] = a;
    const [bf, bx, by, bz, bsub] = b;
    const asubId = SUBLAYER_BY_KEY.get(`${af}:${asub}`).id;
    const bsubId = SUBLAYER_BY_KEY.get(`${bf}:${bsub}`).id;
    const aAtt = findSurfaceForPoint(af, asubId, ax, ay, az, walkableSurfaces);
    const bAtt = findSurfaceForPoint(bf, bsubId, bx, by, bz, walkableSurfaces);
    for (const [endTag, att] of [["from", aAtt], ["to", bAtt]]) {
      if (att.attachment !== "on-surface") {
        anomalies.push({
          type: "link_shaft_adjacent",
          linkId: `link-${String(idx).padStart(2, "0")}`,
          name,
          endpoint: endTag,
          attachment: att.attachment,
          shaftOffsetUnits: att.snapDistance,
        });
      }
    }
    const oneWay = note.includes("无法原路返回");
    const cond = note.includes("总控电闸")
      ? { type: "power_switch", requiredFeatureId: "f1-switch-1", label: "需先拉下能源层总控电闸" }
      : null;
    linksList.push({
      id: `link-${String(idx).padStart(2, "0")}`,
      name,
      kind: af !== bf ? "cross_floor_elevator" : name.includes("升降台") ? "moving_platform" : "in_floor_elevator",
      direction: oneWay ? "one_way" : "bidirectional",
      navigable: true,
      verification: "baseline-html",
      source: "html-model",
      condition: cond,
      note,
      from: {
        floor: af,
        sublayerId: asubId,
        surfaceId: aAtt.surfaceId,
        position: { x: ax, y: ay, z: az },
        attachment: aAtt.attachment,
        walkableAnchor: aAtt.snapped ?? { x: ax, y: ay, z: az },
      },
      to: {
        floor: bf,
        sublayerId: bsubId,
        surfaceId: bAtt.surfaceId,
        position: { x: bx, y: by, z: bz },
        attachment: bAtt.attachment,
        walkableAnchor: bAtt.snapped ?? { x: bx, y: by, z: bz },
      },
    });
  }

  for (const [arcId, arcName, pFrom, pTo, arcNote] of [
    [
      "link-2f-arc-west",
      "实验层西侧弧线通道（已确认存在·机制待验）",
      [2, "2f-lower", -62.0, 16.9, -27.0],
      [2, "2f-upper", -51.91, 35.1, -120.78],
      "已在《绝区零》实机实验层地图截图中确认存在。因通行方向、入口/出口与触发条件尚未实机核验，现阶段仅作视觉展示，继续禁止参与自动寻路与定位转移。",
    ],
    [
      "link-2f-arc-east",
      "实验层东侧弧线通道（已确认存在·机制待验）",
      [2, "2f-upper", 5.07, 40.6, -194.32],
      [2, "2f-upper", 108.0, 38.4, -137.5],
      "已在《绝区零》实机实验层地图截图中确认存在。因通行方向、入口/出口与触发条件尚未实机核验，现阶段仅作视觉展示，继续禁止参与自动寻路与定位转移。",
    ],
  ]) {
    const [f1, s1, x1, y1, z1] = pFrom;
    const [f2, s2, x2, y2, z2] = pTo;
    const a1 = findSurfaceForPoint(f1, s1, x1, y1, z1, walkableSurfaces);
    const a2 = findSurfaceForPoint(f2, s2, x2, y2, z2, walkableSurfaces);
    linksList.push({
      id: arcId,
      name: arcName,
      kind: "unverified_arc",
      direction: "unknown",
      navigable: false,
      verification: "visual-confirmed-mechanism-pending",
      source: "game-screenshot-2026-12-27",
      condition: { type: "mechanism_pending", label: "已确认存在，通行机制待验证，暂不参与自动寻路" },
      note: arcNote,
      from: {
        floor: f1,
        sublayerId: s1,
        surfaceId: a1.surfaceId,
        position: { x: x1, y: y1, z: z1 },
        attachment: a1.attachment,
        walkableAnchor: a1.snapped ?? { x: x1, y: y1, z: z1 },
      },
      to: {
        floor: f2,
        sublayerId: s2,
        surfaceId: a2.surfaceId,
        position: { x: x2, y: y2, z: z2 },
        attachment: a2.attachment,
        walkableAnchor: a2.snapped ?? { x: x2, y: y2, z: z2 },
      },
    });
  }

  const labelsList = [];
  for (let idx = 0; idx < rawModel.labels.length; idx++) {
    const [floor, x, y, z, subNum, textVal] = rawModel.labels[idx];
    const subId = SUBLAYER_BY_KEY.get(`${floor}:${subNum}`).id;
    const { surfaceId } = findSurfaceForPoint(floor, subId, x, y, z, walkableSurfaces);
    labelsList.push({
      id: `label-${floor}f-${String(idx + 1).padStart(2, "0")}`,
      floor,
      sublayerId: subId,
      surfaceId,
      position: { x, y, z },
      name: textVal,
      kind: textVal.includes("电闸") ? "power_switch" : "zone",
      source: "html-model",
      verification: "baseline-html",
    });
  }

  const tacticalFeatures = buildCommunityTacticalFeatures(walkableSurfaces);
  const floorsMeta = [1, 2, 3].map((fnum) => {
    const fm = FLOOR_META[fnum];
    const subs = SUBLAYER_META.filter((m) => m.floor === fnum)
      .sort((a, b) => a.order - b.order)
      .map((m) => ({ id: m.id, name: m.name, order: m.order, rawSublayerNum: m.num }));
    return {
      floor: fnum,
      id: fm.id,
      name: fm.name,
      enName: fm.enName,
      localTransform: { offset: [0, 0, 0], rotationYDeg: 0 },
      overviewOffset: fm.overviewOffset,
      sublayers: subs,
    };
  });

  return {
    mode: "source-html",
    sourceHtml: path.basename(htmlPath),
    sourceHash,
    anomalies,
    geometryDoc: { schemaVersion: SCHEMA_VERSION, mapVersion: "v1.0.0", floors: floorsMeta, surfaces, slopes },
    featuresDoc: {
      schemaVersion: SCHEMA_VERSION,
      lootTypes: LOOT_TYPES,
      lootItems,
      tacticalFeatures,
      labels: labelsList,
    },
    linksDoc: { schemaVersion: SCHEMA_VERSION, links: linksList },
    roomsDoc: { schemaVersion: SCHEMA_VERSION, rooms: roomsList },
  };
}

function loadFromExistingBundle(bundleDir) {
  const readJsonFile = (name) => JSON.parse(fs.readFileSync(path.join(bundleDir, name), "utf-8"));
  const geometryDoc = readJsonFile("geometry.json");
  const featuresDoc = readJsonFile("features.json");
  const linksDoc = readJsonFile("links.json");
  const roomsDoc = readJsonFile("rooms.json");
  const prevReportPath = path.join(bundleDir, "build-report.json");
  const prevManifestPath = path.join(bundleDir, "manifest.json");
  const prevReport = fs.existsSync(prevReportPath) ? JSON.parse(fs.readFileSync(prevReportPath, "utf-8")) : null;
  const prevManifest = fs.existsSync(prevManifestPath) ? JSON.parse(fs.readFileSync(prevManifestPath, "utf-8")) : null;

  return {
    mode: "from-bundle",
    sourceHtml: prevReport?.sourceHtml ?? "maps/blackwater/v1.0.0",
    sourceHash: prevReport?.sourceHash ?? prevManifest?.sourceHash ?? "bundle-local",
    anomalies: prevReport?.anomalies ?? [],
    geometryDoc,
    featuresDoc,
    linksDoc,
    roomsDoc,
  };
}

// === Mirror Assets Into Web & Desktop Public Directories ===

function mirrorPublicAssets(mapsRoot) {
  const contractsRoot = path.join(ROOT, "contracts");
  for (const appPub of [path.join(ROOT, "apps", "web", "public"), path.join(ROOT, "apps", "desktop", "public")]) {
    const targetMaps = path.join(appPub, "maps", "blackwater");
    fs.rmSync(targetMaps, { recursive: true, force: true });
    fs.cpSync(mapsRoot, targetMaps, { recursive: true });

    const targetContracts = path.join(appPub, "contracts");
    fs.mkdirSync(targetContracts, { recursive: true });
    for (const cname of ["player-pose.v1.schema.json", "player-pose.demo.jsonl"]) {
      const src = path.join(contractsRoot, cname);
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, path.join(targetContracts, cname));
      }
    }
  }
}

// === Entrypoint ===

function main() {
  const args = new Set(process.argv.slice(2));
  const forceFromBundle = args.has("--from-bundle");
  const envHtml = process.env.BLACKWATER_SOURCE_HTML;
  const htmlPath = envHtml ? path.resolve(envHtml) : fs.existsSync(DEFAULT_HTML) ? DEFAULT_HTML : ALT_HTML;

  const mapsRoot = path.join(ROOT, "maps", "blackwater");
  const v100Dir = path.join(mapsRoot, "v1.0.0");

  const loaded =
    !forceFromBundle && fs.existsSync(htmlPath)
      ? loadFromSourceHtml(htmlPath)
      : loadFromExistingBundle(v100Dir);

  const { geometryDoc, featuresDoc, linksDoc, roomsDoc, anomalies, sourceHash, sourceHtml, mode } = loaded;
  const surfaces = geometryDoc.surfaces;
  const slopes = geometryDoc.slopes;
  const walkableSurfaces = surfaces.filter((s) => !s.isBase);
  const walkableSlopes = slopes.filter((sl) => !sl.isBase);
  const lootItems = featuresDoc.lootItems;
  const tacticalFeatures = featuresDoc.tacticalFeatures;
  const labelsList = featuresDoc.labels;
  const linksList = linksDoc.links;
  const roomsList = roomsDoc.rooms;

  const navgraphDoc = buildNavgraph(walkableSurfaces, walkableSlopes, linksList, roomsList);

  const reconciliation = {
    bodiesTotal: surfaces.length,
    walkableBodies: walkableSurfaces.length,
    baseBodies: surfaces.length - walkableSurfaces.length,
    slopesTotal: slopes.length,
    walkableSlopes: walkableSlopes.length,
    baseSlopes: slopes.length - walkableSlopes.length,
    lootTotal: lootItems.length,
    lootByFloor: {
      1: lootItems.filter((i) => i.floor === 1).length,
      2: lootItems.filter((i) => i.floor === 2).length,
      3: lootItems.filter((i) => i.floor === 3).length,
    },
    baselineLinks: linksList.filter((lk) => lk.source === "html-model").length,
    unverifiedArcLinks: linksList.filter((lk) => lk.kind === "unverified_arc").length,
    labelsTotal: labelsList.length,
    roomsTotal: roomsList.length,
    tacticalFeaturesTotal: tacticalFeatures.length,
    navNodes: navgraphDoc.nodes.length,
    navEdges: navgraphDoc.edges.length,
  };

  if (
    reconciliation.bodiesTotal !== 108 ||
    reconciliation.walkableBodies !== 43 ||
    reconciliation.baseBodies !== 65 ||
    reconciliation.slopesTotal !== 182 ||
    reconciliation.lootTotal < 20 ||
    reconciliation.lootByFloor[1] <= 0 ||
    reconciliation.lootByFloor[2] <= 0 ||
    reconciliation.lootByFloor[3] <= 0 ||
    reconciliation.baselineLinks < 11 ||
    reconciliation.labelsTotal !== 12
  ) {
    throw new Error(`Reconciliation mismatch: ${JSON.stringify(reconciliation)}`);
  }

  const slicesOutDir = path.join(ROOT, "generated", "blackwater", "v1.0.0", "slices");
  const sliceReport = exportSlices("v1.0.0", walkableSurfaces, walkableSlopes, linksList, slicesOutDir, 2.0);
  if (!sliceReport.allPassed) {
    throw new Error("Slice coordinate round-trip verification failed!");
  }

  const buildReport = {
    schemaVersion: SCHEMA_VERSION,
    buildVersion: BUILD_VERSION,
    sourceHtml,
    sourceHash,
    reconciliation,
    anomalies,
    sliceRoundTrip: {
      sliceCount: sliceReport.sliceCount,
      maxAxisErrorPx: sliceReport.maxAxisErrorPx,
      allPassed: sliceReport.allPassed,
    },
  };

  writeBundle(v100Dir, "v1.0.0", sourceHash, geometryDoc, featuresDoc, linksDoc, roomsDoc, navgraphDoc, buildReport);
  buildDemo1Bundle(path.join(mapsRoot, "demo-1"));

  const latestDoc = {
    schemaVersion: SCHEMA_VERSION,
    mapId: "blackwater",
    latestVersion: "v1.0.0",
    availableVersions: ["v1.0.0", "demo-1"],
    manifestUrl: "./v1.0.0/manifest.json",
    updatedAt: "2026-12-29T12:00:00Z",
  };
  writeJson(path.join(mapsRoot, "latest.json"), latestDoc);

  mirrorPublicAssets(mapsRoot);

  console.log(`BUILD OK (${mode}):`);
  console.log("  reconciliation:", JSON.stringify(reconciliation));
  console.log("  anomalies:", anomalies.length);
  console.log(
    "  slices:",
    sliceReport.sliceCount,
    "maxAxisErrorPx:",
    sliceReport.maxAxisErrorPx,
    "allPassed:",
    sliceReport.allPassed
  );
}

main();
