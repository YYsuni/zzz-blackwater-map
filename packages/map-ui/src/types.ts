import type { FetchBytesFn, Sha256HexFn } from "@blackwater/map-core";

export interface RuntimePlatformAdapter {
  platform: "web" | "desktop-tauri";
  label: string;
  mapsBaseUrl: string;
  contractsBaseUrl: string;
  fetchMapBytes: FetchBytesFn;
  fetchText: (url: string) => Promise<string>;
  sha256Hex: Sha256HexFn;
}
