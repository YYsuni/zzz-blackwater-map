// Minimal local relay between whitelisted Bilibili video tabs and Blackwater 3D Map tabs.
// Zero network requests, zero storage of viewing history or cookies.

const EXT_VERSION = chrome.runtime.getManifest().version;
const biliPorts = new Set();
const mapPorts = new Set();
let lastSyncPayload = null;

function broadcastToMaps(msg) {
  for (const port of mapPorts) {
    try {
      port.postMessage(msg);
    } catch {
      mapPorts.delete(port);
    }
  }
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === "blackwater-bili") {
    biliPorts.add(port);
    let activeBvid = null;

    port.onMessage.addListener((msg) => {
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "sync") {
        activeBvid = msg.bvid || activeBvid;
        lastSyncPayload = msg;
        broadcastToMaps(msg);
      }
    });

    port.onDisconnect.addListener(() => {
      biliPorts.delete(port);
      if (activeBvid) {
        if (lastSyncPayload && lastSyncPayload.bvid === activeBvid) {
          lastSyncPayload = null;
        }
        broadcastToMaps({ type: "disconnected", bvid: activeBvid });
      }
    });
  } else if (port.name === "blackwater-map") {
    mapPorts.add(port);
    try {
      port.postMessage({ type: "hello", version: EXT_VERSION });
      if (lastSyncPayload) {
        port.postMessage(lastSyncPayload);
      }
    } catch {
      // ignore
    }

    port.onMessage.addListener((msg) => {
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "command") {
        for (const bp of biliPorts) {
          try {
            bp.postMessage(msg);
          } catch {
            biliPorts.delete(bp);
          }
        }
      }
    });

    port.onDisconnect.addListener(() => {
      mapPorts.delete(port);
    });
  }
});
