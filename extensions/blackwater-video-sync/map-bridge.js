// One-way read-only bridge script injected on Blackwater 3D Map tabs to relay local extension video progress.

(() => {
  const EXT_VERSION = chrome.runtime.getManifest().version;
  const TARGET_ORIGIN = window.location.origin;
  let port = null;

  function connect() {
    if (port) return;
    try {
      port = chrome.runtime.connect({ name: "blackwater-map" });
      port.onMessage.addListener((msg) => {
        if (!msg || typeof msg !== "object") return;
        if (msg.type === "hello") {
          window.postMessage(
            { type: "blackwater-extension-hello", version: msg.version || EXT_VERSION },
            TARGET_ORIGIN
          );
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
            TARGET_ORIGIN
          );
        } else if (msg.type === "disconnected") {
          window.postMessage(
            {
              type: "blackwater-video-sync-disconnected",
              bvid: msg.bvid,
            },
            TARGET_ORIGIN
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
    if (ev.source !== window || ev.origin !== TARGET_ORIGIN || !ev.data || typeof ev.data !== "object") return;
    if (ev.data.type === "blackwater-extension-ping") {
      connect();
      window.postMessage(
        { type: "blackwater-extension-hello", version: EXT_VERSION },
        TARGET_ORIGIN
      );
    }
  });

  connect();
})();
