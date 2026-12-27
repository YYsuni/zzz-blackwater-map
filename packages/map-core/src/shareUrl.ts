import type { ShareViewState } from "./types.js";

/**
 * Dual-mode share URL encoder/decoder supporting both:
 * - Standard path+query: `/map/blackwater?floor=2&layer=2f-upper&poi=f2-keycard-3`
 * - Hash fallback for static hosting / file:// / Tauri: `#/map/blackwater?floor=2&layer=2f-upper&poi=f2-keycard-3`
 * Strictly never encodes live player coordinates or personal data.
 */
export function encodeShareUrl(
  state: ShareViewState,
  baseUrl = "",
  mode: "query" | "hash" = "hash"
): string {
  const params = new URLSearchParams();
  if (state.mapVersion) params.set("v", state.mapVersion);
  if (state.floor) params.set("floor", String(state.floor));
  if (state.layer) params.set("layer", state.layer);
  if (state.poi) params.set("poi", state.poi);
  if (state.from) params.set("from", state.from);
  if (state.to) params.set("to", state.to);
  if (state.filters && state.filters.length > 0) params.set("filters", state.filters.join(","));

  const qs = params.toString();
  const suffix = qs ? `?${qs}` : "";
  const cleanBase = baseUrl.replace(/\/$/, "");
  if (mode === "query") {
    return `${cleanBase}/map/blackwater${suffix}`;
  }
  return `${cleanBase}#/map/blackwater${suffix}`;
}

export function decodeShareUrl(urlOrFragment: string): ShareViewState {
  let queryStr = "";
  const hashIdx = urlOrFragment.indexOf("#");
  if (hashIdx >= 0) {
    const hashPart = urlOrFragment.slice(hashIdx + 1);
    const qIdx = hashPart.indexOf("?");
    if (qIdx >= 0) queryStr = hashPart.slice(qIdx + 1);
  }
  if (!queryStr) {
    const qIdx = urlOrFragment.indexOf("?");
    if (qIdx >= 0) {
      const endIdx = hashIdx > qIdx ? hashIdx : urlOrFragment.length;
      queryStr = urlOrFragment.slice(qIdx + 1, endIdx);
    }
  }

  const params = new URLSearchParams(queryStr);
  const out: ShareViewState = { mapId: "blackwater" };

  const v = params.get("v");
  if (v && /\S/.test(v)) out.mapVersion = v.trim();

  const floorRaw = params.get("floor");
  if (floorRaw === "1" || floorRaw === "2" || floorRaw === "3") {
    out.floor = Number(floorRaw) as 1 | 2 | 3;
  }

  const layer = params.get("layer");
  if (layer && /\S/.test(layer)) out.layer = layer.trim();

  const poi = params.get("poi");
  if (poi && /\S/.test(poi)) out.poi = poi.trim();

  const from = params.get("from");
  if (from && /\S/.test(from)) out.from = from.trim();

  const to = params.get("to");
  if (to && /\S/.test(to)) out.to = to.trim();

  const filters = params.get("filters");
  if (filters && /\S/.test(filters)) {
    out.filters = filters
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }

  return out;
}
