// Bridge script injected on Blackwater 3D Map tabs to relay local extension video sync events.

(() => {
  const EXT_VERSION = chrome.runtime.getManifest().version;
  let port = null;

  function connect() {
    if (port) return;
    try {
      port = chrome.runtime.connect({ name: "blackwater-map" });
      port.onMessage.addListener((msg) => {
        if (!msg || typeof msg !== "object") return;
        if (msg.type === "hello") {
          window.postMessage({ type: "blackwater-extension-hello", version: msg.version || EXT_VERSION }, "*");
        } else if (msg.type === "sync") {
          window.postMessage(
            {
              type: "blackwater-video-sync",
              source: "extension",
              videoId: msg.videoId,
              bvid: msg.bvid,
              currentTimeMs: msg.currentTimeMs,
              durationMs: msg.durationMs,
              paused: msg.paused,
              playbackRate: msg.playbackRate,
            },
            "*"
          );
        } else if (msg.type === "disconnected") {
          window.postMessage(
            {
              type: "blackwater-video-sync-disconnected",
              bvid: msg.bvid,
            },
            "*"
          );
        }
      });
      port.onDisconnect.addListener(() => {
        port = null;
      });
    } catch {
      port = null;
    }
  }

  window.addEventListener("message", (ev) => {
    if (ev.source !== window || !ev.data || typeof ev.data !== "object") return;
    if (ev.data.type === "blackwater-video-command") {
      connect();
      if (!port) return;
      try {
        port.postMessage({
          type: "command",
          action: ev.data.action,
          bvid: ev.data.bvid,
          sec: ev.data.sec,
        });
      } catch {
        port = null;
      }
    } else if (ev.data.type === "blackwater-extension-ping") {
      connect();
      window.postMessage({ type: "blackwater-extension-hello", version: EXT_VERSION }, "*");
    }
  });

  connect();
})();
