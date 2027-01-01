import type {
  FeaturesDoc,
  GeometryDoc,
  LatestPointer,
  LinksDoc,
  MapBundle,
  MapManifest,
  NavGraphDoc,
  RoomsDoc,
} from "./types.js";

export type FetchBytesFn = (relativePath: string) => Promise<Uint8Array>;
export type Sha256HexFn = (bytes: Uint8Array) => Promise<string>;

export interface BundleVerifyResult {
  ok: boolean;
  bundle?: MapBundle;
  error?: string;
}

export const CLIENT_VERSION = "1.4.13";

export function compareSemver(a: string, b: string): number {
  const pa = a.split(".").map((n) => parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * Loads and cryptographically verifies a versioned map bundle (size + SHA-256 + schema + compatibility).
 * Rejects any corrupt, tampered, or incompatible bundle atomically before switching.
 */
export async function loadVerifiedBundle(
  version: string,
  fetchBytes: FetchBytesFn,
  sha256Hex: Sha256HexFn,
  clientVersion = CLIENT_VERSION
): Promise<BundleVerifyResult> {
  const decoder = new TextDecoder("utf-8");
  let manifest: MapManifest;
  try {
    const rawManifest = await fetchBytes(`${version}/manifest.json`);
    manifest = JSON.parse(decoder.decode(rawManifest)) as MapManifest;
  } catch (err) {
    return { ok: false, error: `manifest_load_failed: ${(err as Error).message}` };
  }

  if (manifest.mapId !== "blackwater" || manifest.mapVersion !== version) {
    return {
      ok: false,
      error: `manifest_identity_mismatch: expected blackwater/${version}, got ${manifest.mapId}/${manifest.mapVersion}`,
    };
  }
  if (compareSemver(clientVersion, manifest.minClientVersion) < 0) {
    return {
      ok: false,
      error: `client_incompatible: requires >=${manifest.minClientVersion}, current=${clientVersion}`,
    };
  }

  const requiredFiles = ["geometry.json", "features.json", "links.json", "rooms.json", "navgraph.json"] as const;
  const parsed: Record<string, unknown> = {};

  for (const fname of requiredFiles) {
    const entry = manifest.files[fname];
    if (!entry) {
      return { ok: false, error: `manifest_missing_file_entry: ${fname}` };
    }
    let bytes: Uint8Array;
    try {
      bytes = await fetchBytes(`${version}/${fname}`);
    } catch (err) {
      return { ok: false, error: `file_fetch_failed(${fname}): ${(err as Error).message}` };
    }
    if (bytes.byteLength !== entry.size) {
      return {
        ok: false,
        error: `size_mismatch(${fname}): expected=${entry.size}, got=${bytes.byteLength}`,
      };
    }
    const digest = await sha256Hex(bytes);
    if (digest.toLowerCase() !== entry.sha256.toLowerCase()) {
      return {
        ok: false,
        error: `sha256_mismatch(${fname}): expected=${entry.sha256}, got=${digest}`,
      };
    }
    try {
      parsed[fname] = JSON.parse(decoder.decode(bytes));
    } catch (err) {
      return { ok: false, error: `json_parse_failed(${fname}): ${(err as Error).message}` };
    }
  }

  const geometry = parsed["geometry.json"] as GeometryDoc;
  if (geometry.mapVersion !== version) {
    return {
      ok: false,
      error: `geometry_version_mismatch: expected=${version}, got=${geometry.mapVersion}`,
    };
  }

  return {
    ok: true,
    bundle: {
      manifest,
      geometry,
      features: parsed["features.json"] as FeaturesDoc,
      links: parsed["links.json"] as LinksDoc,
      rooms: parsed["rooms.json"] as RoomsDoc,
      navgraph: parsed["navgraph.json"] as NavGraphDoc,
    },
  };
}

export interface BundleSwitchOutcome {
  switched: boolean;
  activeVersion: string;
  bundle: MapBundle;
  statusNote: string;
}

/**
 * Atomic version switcher with offline/corruption fallback:
 * Keeps `currentBundle` intact whenever remote check or SHA-256 verification fails.
 */
export async function trySwitchBundleVersion(
  currentBundle: MapBundle,
  targetVersion: string,
  fetchBytes: FetchBytesFn,
  sha256Hex: Sha256HexFn
): Promise<BundleSwitchOutcome> {
  const res = await loadVerifiedBundle(targetVersion, fetchBytes, sha256Hex);
  if (!res.ok || !res.bundle) {
    return {
      switched: false,
      activeVersion: currentBundle.manifest.mapVersion,
      bundle: currentBundle,
      statusNote: `更新校验失败，已回退保留 ${currentBundle.manifest.mapVersion}（原因：${res.error}）`,
    };
  }
  return {
    switched: true,
    activeVersion: res.bundle.manifest.mapVersion,
    bundle: res.bundle,
    statusNote: `已整包切换至 ${res.bundle.manifest.mapVersion}（SHA-256 全部通过）`,
  };
}

export async function loadLatestPointer(fetchBytes: FetchBytesFn): Promise<LatestPointer> {
  const raw = await fetchBytes("latest.json");
  return JSON.parse(new TextDecoder("utf-8").decode(raw)) as LatestPointer;
}
