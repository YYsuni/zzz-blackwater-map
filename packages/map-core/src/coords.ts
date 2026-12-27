import type { GeometryDoc, SliceMeta, SlopeDef, SurfaceDef } from "./types.js";

/**
 * Normalize angle into [0, 360).
 * Convention: North (-Z) = 0 deg, East (+X) = 90 deg, clockwise positive.
 */
export function normalizeAngleDeg(deg: number): number {
  const m = deg % 360;
  return m < 0 ? m + 360 : m;
}

/**
 * Signed shortest angular delta from `fromDeg` to `toDeg` in (-180, 180].
 * Example: 358 -> 2 returns +4 (clockwise).
 */
export function shortestAngleDeltaDeg(fromDeg: number, toDeg: number): number {
  const a = normalizeAngleDeg(fromDeg);
  const b = normalizeAngleDeg(toDeg);
  let diff = b - a;
  if (diff > 180) diff -= 360;
  if (diff <= -180) diff += 360;
  return diff;
}

export function lerpAngleDeg(fromDeg: number, toDeg: number, t: number): number {
  return normalizeAngleDeg(fromDeg + shortestAngleDeltaDeg(fromDeg, toDeg) * t);
}

/**
 * Slice pixel coordinate mapping:
 * Top-left pixel center is (x0, z0), density r pixels per map unit.
 */
export function worldToSlicePixel(
  x: number,
  z: number,
  slice: Pick<SliceMeta, "origin" | "pixelsPerUnit">
): { u: number; v: number } {
  return {
    u: (x - slice.origin.x0) * slice.pixelsPerUnit,
    v: (z - slice.origin.z0) * slice.pixelsPerUnit,
  };
}

export function slicePixelToWorld(
  u: number,
  v: number,
  slice: Pick<SliceMeta, "origin" | "pixelsPerUnit">
): { x: number; z: number } {
  return {
    x: slice.origin.x0 + u / slice.pixelsPerUnit,
    z: slice.origin.z0 + v / slice.pixelsPerUnit,
  };
}

export function pointInPolygonXZ(x: number, z: number, flatXZ: number[]): boolean {
  let inside = false;
  const n = Math.floor(flatXZ.length / 2);
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = flatXZ[2 * i];
    const zi = flatXZ[2 * i + 1];
    const xj = flatXZ[2 * j];
    const zj = flatXZ[2 * j + 1];
    const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointInSurfaceXZ(x: number, z: number, surface: SurfaceDef): boolean {
  if (
    x < surface.bbox.minX ||
    x > surface.bbox.maxX ||
    z < surface.bbox.minZ ||
    z > surface.bbox.maxZ
  ) {
    return false;
  }
  if (!pointInPolygonXZ(x, z, surface.outer)) return false;
  for (const hole of surface.holes) {
    if (pointInPolygonXZ(x, z, hole)) return false;
  }
  return true;
}

/**
 * Barycentric height interpolation on a walkable slope triangle in XZ.
 * Returns null if (x, z) lies outside the triangle.
 */
export function interpolateSlopeHeight(x: number, z: number, slope: SlopeDef): number | null {
  const [a, b, c] = slope.vertices;
  const detT = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
  if (Math.abs(detT) < 1e-9) return null;
  const l1 = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / detT;
  const l2 = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / detT;
  const l3 = 1 - l1 - l2;
  const eps = -1e-4;
  if (l1 < eps || l2 < eps || l3 < eps) return null;
  return l1 * a[1] + l2 * b[1] + l3 * c[1];
}

export interface SurfaceHit {
  kind: "surface" | "slope";
  id: string;
  floor: 1 | 2 | 3;
  sublayerId: string;
  y: number;
}

/**
 * Query all walkable surfaces/slopes covering (x, z) within an explicit (floor, sublayerId).
 * Never deduces floor from Y; returns all hits so overlapping surfaces stay explicit.
 */
export function queryWalkableAt(
  geometry: GeometryDoc,
  floor: 1 | 2 | 3,
  sublayerId: string,
  x: number,
  z: number
): SurfaceHit[] {
  const hits: SurfaceHit[] = [];
  for (const s of geometry.surfaces) {
    if (s.isBase || s.floor !== floor || s.sublayerId !== sublayerId) continue;
    if (pointInSurfaceXZ(x, z, s)) {
      hits.push({ kind: "surface", id: s.id, floor: s.floor, sublayerId: s.sublayerId, y: s.topY });
    }
  }
  for (const sl of geometry.slopes) {
    if (sl.isBase || sl.floor !== floor || sl.sublayerId !== sublayerId) continue;
    const y = interpolateSlopeHeight(x, z, sl);
    if (y !== null) {
      hits.push({ kind: "slope", id: sl.id, floor: sl.floor, sublayerId: sl.sublayerId, y });
    }
  }
  return hits;
}

/**
 * Resolve deterministic height when a single unique carrying surface matches (floor, sublayerId, x, z).
 * Returns null if ambiguous (multiple surfaces at different heights) or outside walkable geometry.
 */
export function resolveUniqueHeight(
  geometry: GeometryDoc,
  floor: 1 | 2 | 3,
  sublayerId: string,
  x: number,
  z: number
): SurfaceHit | null {
  const hits = queryWalkableAt(geometry, floor, sublayerId, x, z);
  if (hits.length === 1) return hits[0];
  if (hits.length > 1) {
    const distinctHeights = new Set(hits.map((h) => Math.round(h.y * 10)));
    if (distinctHeights.size === 1) return hits[0];
  }
  return null;
}
