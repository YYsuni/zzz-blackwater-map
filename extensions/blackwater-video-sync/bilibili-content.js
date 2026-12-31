// Strictly read-only progress reader for whitelisted Bilibili Blackwater guide videos.
// Does NOT read cookies, does NOT modify Bilibili UI/ads, does NOT fetch external servers.

(() => {
  const WHITELIST = {
    BV1xdk9zXEwd: "bili-BV1xdk9zXEwd-p1",
    BV1YUSxzuE4T: "bili-BV1YUSxzuE4T-p1",
    BV1c9m2zzExu: "bili-BV1c9m2zzExu-p1",
    BV19eCAzZEUD: "bili-BV19eCAzZEUD-p1",
    BV12vC4zLExh: "bili-BV12vC4zLExh-p1",
    BV1UUCqzjEHL: "bili-BV1UUCqzjEHL-p1",
  };

  let port = null;
  let activeBvid = null;
  let activeVideoId = null;
  let hookedVideo = null;
  let lastSentAt = 0;
  let lastTimeMs = -1;
  let lastPaused = null;

  function extractBvid() {
    const m = /\/video\/(BV[0-9A-Za-z]+)/i.exec(location.pathname);
    return m ? m[1] : null;
  }

  function resolveWhitelisted(bvid) {
    if (!bvid) return null;
    for (const [k, v] of Object.entries(WHITELIST)) {
      if (k.toLowerCase() === bvid.toLowerCase()) {
        return { bvid: k, videoId: v };
      }
    }
    return null;
  }

  function pickVideo() {
    const list = Array.from(document.querySelectorAll("bwp-video, video"));
    if (list.length === 0) return null;
    return list.find((el) => Number.isFinite(el.duration) && el.duration > 5) || list[0];
  }

  function disconnectPort() {
    if (port) {
      try {
        port.disconnect();
      } catch {
        // ignore
      }
      port = null;
    }
    activeBvid = null;
    activeVideoId = null;
    hookedVideo = null;
    lastTimeMs = -1;
    lastPaused = null;
  }

  function ensurePort(match) {
    if (port && activeBvid === match.bvid) return;
    disconnectPort();
    activeBvid = match.bvid;
    activeVideoId = match.videoId;
    try {
      port = chrome.runtime.connect({ name: "blackwater-bili" });
      port.onDisconnect.addListener(() => {
        port = null;
      });
    } catch {
      port = null;
    }
  }

  function sendState(v, force) {
    if (!port || !activeBvid || !v || !Number.isFinite(v.currentTime)) return;
    const now = performance.now();
    const currentTimeMs = Math.max(0, Math.round(v.currentTime * 1000));
    const durationMs = Number.isFinite(v.duration) ? Math.max(0, Math.round(v.duration * 1000)) : 0;
    const paused = Boolean(v.paused);
    const playbackRate = Number.isFinite(v.playbackRate) ? v.playbackRate : 1;
    if (!force && Math.abs(currentTimeMs - lastTimeMs) < 60 && paused === lastPaused && now - lastSentAt < 250) {
      return;
    }
    lastSentAt = now;
    lastTimeMs = currentTimeMs;
    lastPaused = paused;
    try {
      port.postMessage({
        type: "sync",
        source: "extension",
        videoId: activeVideoId,
        bvid: activeBvid,
        currentTimeMs,
        durationMs,
        paused,
        playbackRate,
      });
    } catch {
      port = null;
    }
  }

  function bindVideo(v) {
    if (!v || hookedVideo === v) return;
    hookedVideo = v;
    ["play", "pause", "seeked", "ratechange", "loadedmetadata"].forEach((evt) => {
      v.addEventListener(evt, () => sendState(v, true), { passive: true });
    });
    v.addEventListener("timeupdate", () => sendState(v, false), { passive: true });
    sendState(v, true);
  }

  setInterval(() => {
    const match = resolveWhitelisted(extractBvid());
    if (!match) {
      if (port) disconnectPort();
      return;
    }
    ensurePort(match);
    const v = pickVideo();
    if (v) {
      bindVideo(v);
      sendState(v, false);
    }
  }, 150);
})();
