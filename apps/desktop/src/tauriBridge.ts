import type {
  DesktopLiveBridge,
  LiveBridgeMessage,
  LiveMonitorEntry,
  LiveWindowEntry,
} from "@blackwater/map-ui";

interface TauriChannelLike<T> {
  onmessage: (msg: T) => void;
}

interface TauriGlobalCore {
  invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T>;
  Channel: new <T>() => TauriChannelLike<T>;
}

interface TauriGlobal {
  core?: TauriGlobalCore;
}

function getTauriCore(): TauriGlobalCore | null {
  if (typeof window === "undefined") return null;
  const t = (window as unknown as { __TAURI__?: TauriGlobal }).__TAURI__;
  if (t?.core && typeof t.core.invoke === "function" && typeof t.core.Channel === "function") {
    return t.core;
  }
  return null;
}

export function createTauriLiveBridge(): DesktopLiveBridge | undefined {
  const core = getTauriCore();
  if (!core) return undefined;

  return {
    async connect(onMessage: (msg: LiveBridgeMessage) => void): Promise<() => void> {
      const channel = new core.Channel<LiveBridgeMessage>();
      let active = true;
      channel.onmessage = (msg) => {
        if (active) onMessage(msg);
      };
      await core.invoke("register_pose_channel", { onEvent: channel });
      return () => {
        active = false;
      };
    },

    async listWindows(): Promise<{ windows: LiveWindowEntry[]; monitors: LiveMonitorEntry[] }> {
      return await core.invoke("list_windows");
    },

    async control(action: string, extra: Record<string, unknown> = {}): Promise<Record<string, unknown> | null> {
      return await core.invoke("live_control", { action, payload: extra });
    },

    async getDebugRoiDataUrl(): Promise<string | null> {
      return await core.invoke("get_debug_roi");
    },

    async listRoutes(): Promise<unknown[]> {
      const res = await core.invoke<{ routes?: unknown[] }>("list_routes");
      return res?.routes ?? [];
    },

    async getRoute(id: string): Promise<unknown | null> {
      return await core.invoke("get_route", { id });
    },

    async saveRoute(payload: {
      id: string;
      title: string;
      description: string;
      route: unknown;
    }): Promise<unknown | null> {
      const res = await core.invoke<{ ok?: boolean; route?: unknown }>("save_route", {
        id: payload.id,
        title: payload.title,
        description: payload.description,
        route: payload.route,
      });
      return res?.route ?? null;
    },

    async deleteRoute(id: string): Promise<boolean> {
      const res = await core.invoke<{ ok?: boolean }>("delete_route", { id });
      return Boolean(res?.ok);
    },
  };
}
