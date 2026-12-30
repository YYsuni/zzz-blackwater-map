import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  PoseSessionController,
  decodeShareUrl,
  encodeShareUrl,
  findRoute,
  loadVerifiedBundle,
  parsePoseJsonl,
  queryWalkableAt,
  shortestAngleDeltaDeg,
  slicePixelToWorld,
  trySwitchBundleVersion,
  validatePlayerPoseSchema,
  worldToSlicePixel,
  type SliceMeta,
} from "../src/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../..");
const MAPS_DIR = path.join(REPO_ROOT, "maps/blackwater");
const SLICES_DIR = path.join(REPO_ROOT, "generated/blackwater/v1.0.0/slices");
const DEMO_JSONL_PATH = path.join(REPO_ROOT, "contracts/player-pose.demo.jsonl");

const fsFetchBytes = async (rel: string): Promise<Uint8Array> => {
  const buf = await readFile(path.join(MAPS_DIR, rel));
  return new Uint8Array(buf);
};

const nodeSha256Hex = async (bytes: Uint8Array): Promise<string> =>
  createHash("sha256").update(bytes).digest("hex");

describe("@blackwater/map-core P0 & P1 verification", () => {
  it("loads v1.0.0 with SHA-256 verification and reconciles all baseline counts", async () => {
    const res = await loadVerifiedBundle("v1.0.0", fsFetchBytes, nodeSha256Hex);
    expect(res.ok).toBe(true);
    const bundle = res.bundle!;
    expect(bundle.manifest.mapVersion).toBe("v1.0.0");

    const walk = bundle.geometry.surfaces.filter((s) => !s.isBase);
    const base = bundle.geometry.surfaces.filter((s) => s.isBase);
    expect(bundle.geometry.surfaces).toHaveLength(108);
    expect(walk).toHaveLength(43);
    expect(base).toHaveLength(65);
    expect(bundle.geometry.slopes).toHaveLength(182);
    expect(bundle.features.lootItems.length).toBeGreaterThanOrEqual(20);
    expect(bundle.features.lootItems.filter((i) => i.floor === 1).length).toBeGreaterThan(0);
    expect(bundle.features.lootItems.filter((i) => i.floor === 2).length).toBeGreaterThan(0);
    expect(bundle.features.lootItems.filter((i) => i.floor === 3).length).toBeGreaterThan(0);
    expect(bundle.links.links.filter((l) => l.source === "html-model").length).toBeGreaterThanOrEqual(11);
    const arcs = bundle.links.links.filter((l) => l.kind === "unverified_arc");
    expect(arcs).toHaveLength(2);
    expect(arcs.every((l) => l.verification === "visual-confirmed-mechanism-pending" && !l.navigable)).toBe(true);
    expect(bundle.features.labels).toHaveLength(12);
  });

  it("distinguishes overlapping 2F Research Zone sublayers cleanly without Y-only floor guessing", async () => {
    const { bundle } = await loadVerifiedBundle("v1.0.0", fsFetchBytes, nodeSha256Hex);
    const lowerHits = queryWalkableAt(bundle!.geometry, 2, "2f-lower", 100, -80);
    const upperHits = queryWalkableAt(bundle!.geometry, 2, "2f-upper", 100, -80);
    expect(lowerHits.length).toBeGreaterThanOrEqual(1);
    expect(upperHits.length).toBeGreaterThanOrEqual(1);
    expect(lowerHits[0].y).toBeCloseTo(9.5, 1);
    expect(upperHits[0].y).toBeCloseTo(40.6, 1);
  });

  it("verifies all 9 exported sublayer slices for round-trip <= 0.5px and exact distance.f32 size", async () => {
    const reportRaw = await readFile(path.join(SLICES_DIR, "roundtrip-report.json"), "utf-8");
    const report = JSON.parse(reportRaw);
    expect(report.sliceCount).toBe(9);
    expect(report.allPassed).toBe(true);
    expect(report.maxAxisErrorPx).toBeLessThanOrEqual(0.5);

    for (const s of report.slices) {
      const meta = JSON.parse(
        await readFile(path.join(SLICES_DIR, s.sublayerId, "slice.json"), "utf-8")
      ) as SliceMeta;
      const distBytes = await readFile(path.join(SLICES_DIR, s.sublayerId, "distance.f32"));
      expect(distBytes.byteLength).toBe(meta.width * meta.height * 4);

      const wx = meta.origin.x0 + 13.37;
      const wz = meta.origin.z0 + 27.64;
      const { u, v } = worldToSlicePixel(wx, wz, meta);
      const back = slicePixelToWorld(Math.round(u), Math.round(v), meta);
      expect(Math.abs((back.x - wx) * meta.pixelsPerUnit)).toBeLessThanOrEqual(0.5 + 1e-9);
      expect(Math.abs((back.z - wz) * meta.pixelsPerUnit)).toBeLessThanOrEqual(0.5 + 1e-9);
    }
  });

  it("passes all 11 frames of synthetic demo-1 replay with exact angle, cone, transition, and lost semantics", async () => {
    const demoRes = await loadVerifiedBundle("demo-1", fsFetchBytes, nodeSha256Hex);
    expect(demoRes.ok).toBe(true);
    const demoBundle = demoRes.bundle!;

    const rawEvents = parsePoseJsonl(await readFile(DEMO_JSONL_PATH, "utf-8"));
    expect(rawEvents).toHaveLength(11);

    const ctrl = new PoseSessionController(demoBundle);
    const states = rawEvents.map((ev) => {
      const res = ctrl.ingest(ev);
      expect(res.accepted, `frame rejected: ${res.reason}`).toBe(true);
      return res.state;
    });

    // seq 0 -> 1: 358 -> 2 is +4 deg clockwise
    expect(shortestAngleDeltaDeg(358, 2)).toBe(4);
    expect(states[1].lastYawDeltaDeg).toBe(4);

    // seq 2: yawDeg null, viewYawDeg & viewFovDeg valid -> cone visible
    expect(states[2].currentPose?.yawDeg).toBeNull();
    expect(states[2].showViewCone).toBe(true);

    // seq 3: uncertain -> currentPose null, lastReliablePose preserved, cone hidden
    expect(states[3].status).toBe("uncertain");
    expect(states[3].currentPose).toBeNull();
    expect(states[3].lastReliablePose?.z).toBe(-0.8);
    expect(states[3].showViewCone).toBe(false);

    // seq 4: tracking resumes, viewYawDeg null -> cone hidden
    expect(states[4].status).toBe("tracking");
    expect(states[4].showViewCone).toBe(false);

    // seq 5-6: transition via demo-lift
    expect(states[5].status).toBe("transition");
    expect(states[5].activeLinkId).toBe("demo-lift");
    expect(states[6].status).toBe("transition");

    // seq 7: arrives on floor 2 even though Y dropped from 12 -> 10; starts 2nd trail segment (no straight bridge!)
    expect(states[7].currentPose?.floor).toBe(2);
    expect(states[7].currentPose?.y).toBe(10);
    expect(states[7].trailSegments).toHaveLength(2);
    expect(states[7].trailSegments[0].every((p) => p.floor === 1)).toBe(true);
    expect(states[7].trailSegments[1].every((p) => p.floor === 2)).toBe(true);

    // seq 9: lost -> seq 10: starts 3rd independent trail segment
    expect(states[9].status).toBe("lost");
    expect(states[10].status).toBe("tracking");
    expect(states[10].trailSegments).toHaveLength(3);
  });

  it("rejects mismatched mapVersion, out-of-order seq, old session late frames, unverified links, and schema violations", async () => {
    const v1Res = await loadVerifiedBundle("v1.0.0", fsFetchBytes, nodeSha256Hex);
    const v1Bundle = v1Res.bundle!;
    const rawEvents = parsePoseJsonl(await readFile(DEMO_JSONL_PATH, "utf-8"));

    // Real map v1.0.0 MUST reject demo-1 events
    const realCtrl = new PoseSessionController(v1Bundle);
    const badVer = realCtrl.ingest(rawEvents[0]);
    expect(badVer.accepted).toBe(false);
    expect(badVer.reason).toContain("map_version_mismatch");

    // Unverified 2F curved arc MUST be rejected in transition
    const badLink = realCtrl.ingest({
      v: 1,
      mapId: "blackwater",
      mapVersion: "v1.0.0",
      sessionId: "s-1",
      source: "sim",
      seq: 0,
      tCaptureMs: 0,
      status: "transition",
      confidence: 0.9,
      pose: null,
      linkId: "link-2f-arc-west",
    });
    expect(badLink.accepted).toBe(false);
    expect(badLink.reason).toContain("unverified_or_unknown_linkId");

    // Demo controller negative checks: out-of-order seq & old session late frame
    const demoBundle = (await loadVerifiedBundle("demo-1", fsFetchBytes, nodeSha256Hex)).bundle!;
    const demoCtrl = new PoseSessionController(demoBundle);
    expect(demoCtrl.ingest(rawEvents[1]).accepted).toBe(true); // seq 1
    expect(demoCtrl.ingest(rawEvents[0]).accepted).toBe(false); // seq 0 rejected
    demoCtrl.switchSession("demo-run-02");
    const lateOld = demoCtrl.ingest(rawEvents[2]);
    expect(lateOld.accepted).toBe(false);
    expect(lateOld.reason).toContain("session_mismatch");

    // Schema rule: viewYawDeg === null with non-null viewFovDeg MUST fail
    const badSchema = validatePlayerPoseSchema({
      ...(rawEvents[0] as Record<string, unknown>),
      pose: {
        ...((rawEvents[0] as { pose: Record<string, unknown> }).pose),
        viewYawDeg: null,
        viewFovDeg: 70,
      },
    });
    expect(badSchema.ok).toBe(false);
  });

  it("plans verified in-floor, cross-floor, gated, and one-way routes via Dijkstra", async () => {
    const bundle = (await loadVerifiedBundle("v1.0.0", fsFetchBytes, nodeSha256Hex)).bundle!;
    const graph = bundle.navgraph;

    // 1. In-floor + elevator D inside 2F Research Zone (研究区 · 6 区 -> 研究区 · 2 区)
    const r6 = graph.nodes.find((n) => n.label === "研究区 · 6 区")!;
    const r2 = graph.nodes.find((n) => n.label === "研究区 · 2 区")!;
    const researchRoute = findRoute(graph, r6.id, r2.id);
    expect(researchRoute.reachable).toBe(true);
    expect(researchRoute.segments.some((s) => s.linkId === "link-07")).toBe(true);

    // 2. Cross-floor 1F -> 2F blocked until power switch f1-switch-1 is unlocked
    const f1Hub = graph.nodes.find((n) => n.floor === 1 && n.sublayerId === "1f-hub-mid")!;
    const f2Sec = graph.nodes.find((n) => n.floor === 2 && n.label === "安保中心 · 5 区")!;
    const blocked = findRoute(graph, f1Hub.id, f2Sec.id);
    expect(blocked.reachable).toBe(false);
    expect(blocked.reason).toBe("blocked_by_gate");
    expect(blocked.missingGates[0]).toContain("总控电闸");

    const unlocked = findRoute(graph, f1Hub.id, f2Sec.id, {
      unlockedFeatureIds: new Set(["f1-switch-1"]),
    });
    expect(unlocked.reachable).toBe(true);
    expect(unlocked.segments.some((s) => s.crossFloorStage === "enter-transfer-exit")).toBe(true);

    // 3. One-way 2F -> 3F VIP elevator cannot be traversed backwards (3F -> 2F unreachable)
    const f3Entry = graph.nodes.find((n) => n.floor === 3 && n.label === "庄园入口")!;
    const reverseVip = findRoute(graph, f3Entry.id, f2Sec.id, {
      unlockedFeatureIds: new Set(["f1-switch-1"]),
    });
    expect(reverseVip.reachable).toBe(false);
    expect(reverseVip.reason).toBe("unreachable");
  });

  it("encodes/decodes share URLs in both query and hash modes and verifies atomic version switching + corrupt rollback", async () => {
    const state = {
      mapId: "blackwater" as const,
      mapVersion: "v1.0.0",
      floor: 2 as const,
      layer: "2f-upper",
      poi: "f2-keycard-3",
    };
    const hashUrl = encodeShareUrl(state, "https://example.local", "hash");
    const queryUrl = encodeShareUrl(state, "https://example.local", "query");
    expect(decodeShareUrl(hashUrl)).toEqual(state);
    expect(decodeShareUrl(queryUrl)).toEqual(state);

    // Atomic version switch v1.0.0 -> synthetic in-memory v1.0.1-mock
    const v100 = (await loadVerifiedBundle("v1.0.0", fsFetchBytes, nodeSha256Hex)).bundle!;
    const mockFeaturesObj = structuredClone(v100.features);
    mockFeaturesObj.tacticalFeatures.push({
      id: "f2-sync-probe-v101",
      geometryType: "point",
      category: "event_pillar",
      name: "同步验证点（mock）",
      floor: 2,
      sublayerId: "2f-upper",
      surfaceId: v100.geometry.surfaces.find((s) => !s.isBase && s.floor === 2 && s.sublayerId === "2f-upper")!.id,
      position: { x: 62.0, y: 38.9, z: -76.0 },
      attachment: "on-surface",
      snapDistance: 0.0,
      source: "sync-test",
      verification: "synthetic-test",
      spawnCondition: "测试点位",
      meta: { roomHint: "研究区 · 2 区" },
    });
    const mockFeaturesBytes = new TextEncoder().encode(JSON.stringify(mockFeaturesObj));
    const mockGeomBytes = new TextEncoder().encode(
      JSON.stringify({ ...v100.geometry, mapVersion: "v1.0.1-mock" })
    );
    const mockManifest = structuredClone(v100.manifest);
    mockManifest.mapVersion = "v1.0.1-mock";
    mockManifest.files["geometry.json"] = {
      file: "geometry.json",
      size: mockGeomBytes.byteLength,
      sha256: await nodeSha256Hex(mockGeomBytes),
    };
    mockManifest.files["features.json"] = {
      file: "features.json",
      size: mockFeaturesBytes.byteLength,
      sha256: await nodeSha256Hex(mockFeaturesBytes),
    };
    const mockManifestBytes = new TextEncoder().encode(JSON.stringify(mockManifest));

    const mockFetch = async (rel: string): Promise<Uint8Array> => {
      if (rel === "v1.0.1-mock/manifest.json") return mockManifestBytes;
      if (rel === "v1.0.1-mock/geometry.json") return mockGeomBytes;
      if (rel === "v1.0.1-mock/features.json") return mockFeaturesBytes;
      return fsFetchBytes(rel.replace("v1.0.1-mock/", "v1.0.0/"));
    };

    const sw = await trySwitchBundleVersion(v100, "v1.0.1-mock", mockFetch, nodeSha256Hex);
    expect(sw.switched).toBe(true);
    expect(sw.activeVersion).toBe("v1.0.1-mock");
    expect(sw.bundle.features.tacticalFeatures.some((f) => f.id === "f2-sync-probe-v101")).toBe(true);

    // Corrupt file tampering -> rejected atomically, stays on v1.0.0
    const tamperedFetch = async (rel: string): Promise<Uint8Array> => {
      const data = await mockFetch(rel);
      if (rel.endsWith("features.json")) {
        const copy = new Uint8Array(data);
        copy[0] ^= 0x20; // flip 1 bit
        return copy;
      }
      return data;
    };
    const corrupt = await trySwitchBundleVersion(v100, "v1.0.1-mock", tamperedFetch, nodeSha256Hex);
    expect(corrupt.switched).toBe(false);
    expect(corrupt.activeVersion).toBe("v1.0.0");
    expect(corrupt.statusNote).toContain("sha256_mismatch");

    // Offline failure -> stays on v1.0.0
    const offlineFetch = async (): Promise<Uint8Array> => {
      throw new Error("network_offline");
    };
    const offline = await trySwitchBundleVersion(v100, "v1.0.1-mock", offlineFetch, nodeSha256Hex);
    expect(offline.switched).toBe(false);
    expect(offline.activeVersion).toBe("v1.0.0");
  });
});
