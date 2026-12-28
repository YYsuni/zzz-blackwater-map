import { shortestAngleDeltaDeg } from "./coords.js";
import type { MapBundle, PlayerPoseEvent, PosePayload, PoseStatus } from "./types.js";

export interface ValidationResult {
  ok: boolean;
  error?: string;
}

const VALID_SOURCES = new Set(["sim", "vision", "replay"]);
const VALID_STATUSES = new Set(["tracking", "uncertain", "transition", "lost"]);

function isNonBlankString(v: unknown, maxLen = 96): v is string {
  return typeof v === "string" && v.length >= 1 && v.length <= maxLen && /\S/.test(v);
}

function isSafeNonNegInt(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER;
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/**
 * Strictly validates an untrusted JSON object against `contracts/player-pose.v1.schema.json`.
 */
export function validatePlayerPoseSchema(raw: unknown): ValidationResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "event must be a JSON object" };
  }
  const obj = raw as Record<string, unknown>;
  const allowedKeys = new Set([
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
  ]);
  for (const k of Object.keys(obj)) {
    if (!allowedKeys.has(k)) return { ok: false, error: `unexpected property: ${k}` };
  }
  for (const req of allowedKeys) {
    if (!(req in obj)) return { ok: false, error: `missing required property: ${req}` };
  }

  if (obj.v !== 1) return { ok: false, error: "v must be 1" };
  if (obj.mapId !== "blackwater") return { ok: false, error: "mapId must be 'blackwater'" };
  if (!isNonBlankString(obj.mapVersion)) return { ok: false, error: "invalid mapVersion" };
  if (!isNonBlankString(obj.sessionId)) return { ok: false, error: "invalid sessionId" };
  if (typeof obj.source !== "string" || !VALID_SOURCES.has(obj.source)) {
    return { ok: false, error: "invalid source" };
  }
  if (!isSafeNonNegInt(obj.seq)) return { ok: false, error: "invalid seq" };
  if (!isSafeNonNegInt(obj.tCaptureMs)) return { ok: false, error: "invalid tCaptureMs" };
  if (typeof obj.status !== "string" || !VALID_STATUSES.has(obj.status)) {
    return { ok: false, error: "invalid status" };
  }
  if (!isFiniteNumber(obj.confidence) || obj.confidence < 0 || obj.confidence > 1) {
    return { ok: false, error: "confidence must be in [0, 1]" };
  }

  const status = obj.status as PoseStatus;
  if (status === "tracking") {
    if (obj.pose === null || typeof obj.pose !== "object" || Array.isArray(obj.pose)) {
      return { ok: false, error: "tracking status requires non-null pose" };
    }
    const p = obj.pose as Record<string, unknown>;
    const poseKeys = new Set([
      "floor",
      "sublayerId",
      "surfaceId",
      "x",
      "y",
      "z",
      "yawDeg",
      "viewYawDeg",
      "viewFovDeg",
    ]);
    for (const k of Object.keys(p)) {
      if (!poseKeys.has(k)) return { ok: false, error: `unexpected pose property: ${k}` };
    }
    for (const req of poseKeys) {
      if (!(req in p)) return { ok: false, error: `missing pose property: ${req}` };
    }
    if (!Number.isInteger(p.floor) || (p.floor as number) < 1 || (p.floor as number) > 3) {
      return { ok: false, error: "pose.floor must be integer 1..3" };
    }
    if (!isNonBlankString(p.sublayerId)) return { ok: false, error: "invalid pose.sublayerId" };
    if (!isNonBlankString(p.surfaceId)) return { ok: false, error: "invalid pose.surfaceId" };
    if (!isFiniteNumber(p.x) || !isFiniteNumber(p.y) || !isFiniteNumber(p.z)) {
      return { ok: false, error: "pose x/y/z must be finite numbers" };
    }
    if (p.yawDeg !== null && (!isFiniteNumber(p.yawDeg) || p.yawDeg < 0 || p.yawDeg >= 360)) {
      return { ok: false, error: "pose.yawDeg must be null or in [0, 360)" };
    }
    if (
      p.viewYawDeg !== null &&
      (!isFiniteNumber(p.viewYawDeg) || p.viewYawDeg < 0 || p.viewYawDeg >= 360)
    ) {
      return { ok: false, error: "pose.viewYawDeg must be null or in [0, 360)" };
    }
    if (
      p.viewFovDeg !== null &&
      (!isFiniteNumber(p.viewFovDeg) || p.viewFovDeg <= 0 || p.viewFovDeg >= 180)
    ) {
      return { ok: false, error: "pose.viewFovDeg must be null or in (0, 180)" };
    }
    if (p.viewYawDeg === null && p.viewFovDeg !== null) {
      return { ok: false, error: "pose.viewFovDeg must be null when viewYawDeg is null" };
    }
  } else if (obj.pose !== null) {
    return { ok: false, error: `${status} status requires pose === null` };
  }

  if (status === "transition") {
    if (!isNonBlankString(obj.linkId)) {
      return { ok: false, error: "transition status requires non-empty linkId" };
    }
  } else if (obj.linkId !== null) {
    return { ok: false, error: `${status} status requires linkId === null` };
  }

  return { ok: true };
}

export interface TrailPoint {
  floor: 1 | 2 | 3;
  sublayerId: string;
  surfaceId: string;
  x: number;
  y: number;
  z: number;
  seq: number;
  tCaptureMs: number;
}

export interface PoseSessionState {
  sessionId: string | null;
  status: PoseStatus | "idle" | "stale";
  source: PlayerPoseEvent["source"] | null;
  lastSeq: number | null;
  lastCaptureMs: number | null;
  confidence: number;
  currentPose: PosePayload | null;
  lastReliablePose: PosePayload | null;
  activeLinkId: string | null;
  lastYawDeltaDeg: number | null;
  showViewCone: boolean;
  /** Segmented trail: each sub-array is one continuous tracking segment (never bridges transition/lost!). */
  trailSegments: TrailPoint[][];
  rejectedCount: number;
  lastError: string | null;
}

export interface IngestResult {
  accepted: boolean;
  reason?: string;
  state: PoseSessionState;
}

/**
 * Stateful receiver for PlayerPose v1 events enforcing all contract invariants:
 * - Schema check -> session check -> mapVersion check -> surface/link reference integrity -> monotonic seq & tCaptureMs
 * - Rejects late frames from old sessions until explicit `switchSession(sessionId)`
 * - Splits trail segments on `transition` and `lost`; pauses on `uncertain`
 * - Computes shortest-angle yaw delta (e.g. 358 -> 2 = +4 deg CW)
 */
export class PoseSessionController {
  private readonly bundle: MapBundle;
  private readonly surfaceMap = new Map<string, { floor: number; sublayerId: string }>();
  private readonly linkIds = new Set<string>();
  private readonly maxTrailPoints: number;
  private startNewSegmentOnNextTrack = true;
  private state: PoseSessionState;

  constructor(bundle: MapBundle, maxTrailPoints = 20000) {
    this.bundle = bundle;
    this.maxTrailPoints = maxTrailPoints;
    for (const s of bundle.geometry.surfaces) {
      if (!s.isBase) this.surfaceMap.set(s.id, { floor: s.floor, sublayerId: s.sublayerId });
    }
    for (const sl of bundle.geometry.slopes) {
      if (!sl.isBase) this.surfaceMap.set(sl.id, { floor: sl.floor, sublayerId: sl.sublayerId });
    }
    for (const lk of bundle.links.links) {
      if (
        lk.navigable &&
        lk.verification !== "unverified" &&
        lk.verification !== "visual-confirmed-mechanism-pending"
      ) {
        this.linkIds.add(lk.id);
      }
    }
    this.state = this.createEmptyState(null);
  }

  private createEmptyState(sessionId: string | null): PoseSessionState {
    return {
      sessionId,
      status: "idle",
      source: null,
      lastSeq: null,
      lastCaptureMs: null,
      confidence: 0,
      currentPose: null,
      lastReliablePose: null,
      activeLinkId: null,
      lastYawDeltaDeg: null,
      showViewCone: false,
      trailSegments: [],
      rejectedCount: 0,
      lastError: null,
    };
  }

  public getState(): PoseSessionState {
    return {
      ...this.state,
      trailSegments: this.state.trailSegments.map((seg) => [...seg]),
    };
  }

  public switchSession(sessionId: string): PoseSessionState {
    this.startNewSegmentOnNextTrack = true;
    this.state = this.createEmptyState(sessionId);
    return this.getState();
  }

  public markStale(): PoseSessionState {
    if (this.state.status !== "idle") {
      this.state.status = "stale";
      this.state.showViewCone = false;
      this.startNewSegmentOnNextTrack = true;
    }
    return this.getState();
  }

  public ingest(raw: unknown): IngestResult {
    const reject = (reason: string): IngestResult => {
      this.state.rejectedCount += 1;
      this.state.lastError = reason;
      return { accepted: false, reason, state: this.getState() };
    };

    const v = validatePlayerPoseSchema(raw);
    if (!v.ok) return reject(`schema_error: ${v.error}`);

    const ev = raw as PlayerPoseEvent;

    if (ev.mapVersion !== this.bundle.manifest.mapVersion) {
      return reject(
        `map_version_mismatch: event=${ev.mapVersion}, loaded=${this.bundle.manifest.mapVersion}`
      );
    }

    if (this.state.sessionId === null) {
      this.state.sessionId = ev.sessionId;
    } else if (ev.sessionId !== this.state.sessionId) {
      return reject(
        `session_mismatch: expected=${this.state.sessionId}, got=${ev.sessionId} (call switchSession explicitly)`
      );
    }

    if (this.state.lastSeq !== null && ev.seq <= this.state.lastSeq) {
      return reject(`non_monotonic_seq: last=${this.state.lastSeq}, got=${ev.seq}`);
    }
    if (this.state.lastCaptureMs !== null && ev.tCaptureMs < this.state.lastCaptureMs) {
      return reject(`regressing_timestamp: last=${this.state.lastCaptureMs}, got=${ev.tCaptureMs}`);
    }

    if (ev.status === "tracking" && ev.pose) {
      const surf = this.surfaceMap.get(ev.pose.surfaceId);
      if (!surf) {
        return reject(`unknown_surfaceId: ${ev.pose.surfaceId}`);
      }
      if (surf.floor !== ev.pose.floor || surf.sublayerId !== ev.pose.sublayerId) {
        return reject(
          `surface_layer_mismatch: surface=${ev.pose.surfaceId} belongs to F${surf.floor}/${surf.sublayerId}, got F${ev.pose.floor}/${ev.pose.sublayerId}`
        );
      }
    }

    if (ev.status === "transition" && ev.linkId) {
      if (!this.linkIds.has(ev.linkId)) {
        return reject(`unverified_or_unknown_linkId: ${ev.linkId}`);
      }
    }

    // Commit valid frame
    this.state.lastSeq = ev.seq;
    this.state.lastCaptureMs = ev.tCaptureMs;
    this.state.source = ev.source;
    this.state.confidence = ev.confidence;
    this.state.status = ev.status;
    this.state.lastError = null;

    if (ev.status === "tracking" && ev.pose) {
      const prevYaw = this.state.lastReliablePose?.yawDeg ?? null;
      this.state.lastYawDeltaDeg =
        prevYaw !== null && ev.pose.yawDeg !== null
          ? shortestAngleDeltaDeg(prevYaw, ev.pose.yawDeg)
          : null;

      // Also break trail if floor changed unexpectedly without a transition frame
      if (
        this.state.lastReliablePose &&
        this.state.lastReliablePose.floor !== ev.pose.floor
      ) {
        this.startNewSegmentOnNextTrack = true;
      }

      this.state.currentPose = ev.pose;
      this.state.lastReliablePose = ev.pose;
      this.state.activeLinkId = null;
      this.state.showViewCone = ev.pose.viewYawDeg !== null && ev.pose.viewFovDeg !== null;

      const pt: TrailPoint = {
        floor: ev.pose.floor,
        sublayerId: ev.pose.sublayerId,
        surfaceId: ev.pose.surfaceId,
        x: ev.pose.x,
        y: ev.pose.y,
        z: ev.pose.z,
        seq: ev.seq,
        tCaptureMs: ev.tCaptureMs,
      };
      if (this.startNewSegmentOnNextTrack || this.state.trailSegments.length === 0) {
        this.state.trailSegments.push([pt]);
        this.startNewSegmentOnNextTrack = false;
      } else {
        const curSeg = this.state.trailSegments[this.state.trailSegments.length - 1];
        const prev = curSeg[curSeg.length - 1];
        const moved = !prev || Math.hypot(pt.x - prev.x, pt.z - prev.z) >= 0.18 || pt.sublayerId !== prev.sublayerId;
        if (moved) {
          curSeg.push(pt);
        }
      }
      this.trimTrailBuffer();
    } else if (ev.status === "uncertain") {
      // Keep lastReliablePose dimmed, pause trail drawing without wiping history
      this.state.currentPose = null;
      this.state.activeLinkId = null;
      this.state.showViewCone = false;
      this.state.lastYawDeltaDeg = null;
    } else if (ev.status === "transition") {
      this.state.currentPose = null;
      this.state.activeLinkId = ev.linkId;
      this.state.showViewCone = false;
      this.state.lastYawDeltaDeg = null;
      this.startNewSegmentOnNextTrack = true;
    } else if (ev.status === "lost") {
      this.state.currentPose = null;
      this.state.activeLinkId = null;
      this.state.showViewCone = false;
      this.state.lastYawDeltaDeg = null;
      this.startNewSegmentOnNextTrack = true;
    }

    return { accepted: true, state: this.getState() };
  }

  private trimTrailBuffer(): void {
    let total = this.state.trailSegments.reduce((acc, s) => acc + s.length, 0);
    while (total > this.maxTrailPoints && this.state.trailSegments.length > 0) {
      const first = this.state.trailSegments[0];
      first.shift();
      total -= 1;
      if (first.length === 0) this.state.trailSegments.shift();
    }
  }
}

export function parsePoseJsonl(jsonlText: string): unknown[] {
  return jsonlText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line));
}
