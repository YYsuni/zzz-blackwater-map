import type { FetchBytesFn, Sha256HexFn } from "@blackwater/map-core";

export interface LiveWindowEntry {
  hwnd: number;
  title: string;
  clientWidth: number;
  clientHeight: number;
  isGame: boolean;
}

export interface LiveMonitorEntry {
  id: string;
  label: string;
  width: number;
  height: number;
}

export interface LiveBridgeMessage {
  type?: string;
  status?: Record<string, unknown>;
  event?: unknown;
  lastEvent?: unknown;
  polished?: unknown;
  draftRoute?: unknown;
  reason?: "user_stop" | "video_eof";
}

export interface VideoSyncEvent {
  type: "sync" | "closed";
  videoId: string;
  bvid?: string;
  currentTimeMs?: number;
  durationMs?: number;
  paused?: boolean;
  playbackRate?: number;
}

export interface DesktopLiveBridge {
  connect(onMessage: (msg: LiveBridgeMessage) => void): Promise<() => void>;
  listWindows(): Promise<{ windows: LiveWindowEntry[]; monitors: LiveMonitorEntry[] }>;
  control(action: string, extra?: Record<string, unknown>): Promise<Record<string, unknown> | null>;
  getDebugRoiDataUrl(): Promise<string | null>;
  listRoutes(): Promise<unknown[]>;
  getRoute(id: string): Promise<unknown | null>;
  saveRoute(payload: {
    id: string;
    title: string;
    description: string;
    route: unknown;
  }): Promise<unknown | null>;
  deleteRoute(id: string): Promise<boolean>;
  connectVideoSync?(onEvent: (ev: VideoSyncEvent) => void): Promise<() => void>;
  openVideoGuideWindow?(payload: {
    videoId: string;
    bvid: string;
    url: string;
    title: string;
  }): Promise<void>;
  seekVideoGuideWindow?(sec: number): Promise<void>;
  toggleVideoGuidePlay?(): Promise<void>;
  closeVideoGuideWindow?(): Promise<void>;
  openExternalBilibiliUrl?(url: string): Promise<void>;
}

export interface RuntimePlatformAdapter {
  platform: "web" | "desktop-tauri";
  label: string;
  mapsBaseUrl: string;
  contractsBaseUrl: string;
  fetchMapBytes: FetchBytesFn;
  fetchText: (url: string) => Promise<string>;
  sha256Hex: Sha256HexFn;
  liveBridge?: DesktopLiveBridge;
}
