// Side Panel bridge: hosts the online Blackwater 3D Map (?embed=sidepanel)
// and forwards read-only whitelisted Bilibili progress from background.js to the map iframe.

(() => {
  const MAP_ORIGIN = "https://zzz-blackwater.yysuni.com";
  const EXT_VERSION = chrome.runtime.getManifest().version;
  const iframe = document.getElementById("mapFrame");

  let port = null;
  let iframeReady = false;
  let pendingSync = null;
  let reconnectTimer = null;

  function postToMap(payload) {
    if (!iframe || !iframe.contentWindow) return;
    try {
      iframe.contentWindow.postMessage(payload, MAP_ORIGIN);
    } catch {
      // ignore if iframe not yet navigated to MAP_ORIGIN
    }
  }

  function flushPending() {
    if (!iframeReady) return;
    postToMap({ type: "blackwater-extension-hello", version: EXT_VERSION });
    if (pendingSync) {
      postToMap(pendingSync);
    }
  }

  function connect() {
    if (port) return;
    try {
      port = chrome.runtime.connect({ name: "blackwater-sidepanel" });
      port.onMessage.addListener((msg) => {
        if (!msg || typeof msg !== "object") return;
        if (msg.type === "hello") {
          postToMap({
            type: "blackwater-extension-hello",
            version: msg.version || EXT_VERSION,
          });
        } else if (msg.type === "sync") {
          const payload = {
            type: "blackwater-video-sync",
            source: "extension",
            videoId: msg.videoId,
            bvid: msg.bvid,
            currentTimeMs: msg.currentTimeMs,
            durationMs: msg.durationMs,
            paused: msg.paused,
            playbackRate: msg.playbackRate,
          };
          pendingSync = payload;
          if (iframeReady) postToMap(payload);
        } else if (msg.type === "disconnected") {
          pendingSync = null;
          if (iframeReady) {
            postToMap({
              type: "blackwater-video-sync-disconnected",
              bvid: msg.bvid,
            });
          }
        }
      });

      port.onDisconnect.addListener(() => {
        port = null;
        if (!reconnectTimer) {
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            connect();
          }, 800);
        }
      });
    } catch {
      port = null;
    }
  }

  window.addEventListener("message", (ev) => {
    if (ev.origin !== MAP_ORIGIN || !ev.data || typeof ev.data !== "object") return;
    if (ev.data.type === "blackwater-sidepanel-ready") {
      iframeReady = true;
      flushPending();
      if (port) {
        try {
          port.postMessage({ type: "request-sync" });
        } catch {
          // ignore
        }
      }
    }
  });

  if (iframe) {
    iframe.addEventListener("load", () => {
      iframeReady = true;
      flushPending();
    });
  }

  connect();
})();
