// One-way read-only local relay + native Side Panel controller for Blackwater 3D Tactical Map.
// Zero network requests, zero playback control, zero storage of viewing history or cookies.

const EXT_VERSION = chrome.runtime.getManifest().version;
const sidePanelPorts = new Set();
const mapTabPorts = new Set();

// Per-tab whitelisted Bilibili video state: tabId -> { bvid, lastSync }
const biliTabs = new Map();
let activeTabId = null;

function enableClickToOpenSidePanel() {
  if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {
      // ignore on browsers without setPanelBehavior
    });
  }
}

enableClickToOpenSidePanel();
chrome.runtime.onInstalled.addListener(enableClickToOpenSidePanel);
chrome.runtime.onStartup.addListener(enableClickToOpenSidePanel);

function setTabBadge(tabId, active) {
  if (typeof tabId !== "number" || !chrome.action) return;
  try {
    if (active) {
      chrome.action.setBadgeBackgroundColor({ tabId, color: "#92c908" });
      chrome.action.setBadgeText({ tabId, text: "ON" });
    } else {
      chrome.action.setBadgeText({ tabId, text: "" });
    }
  } catch {
    // tab may already be closed
  }
}

function sendToPorts(ports, msg) {
  for (const port of ports) {
    try {
      port.postMessage(msg);
    } catch {
      ports.delete(port);
    }
  }
}

function pushActiveTabStateToSidePanels() {
  const entry = typeof activeTabId === "number" ? biliTabs.get(activeTabId) : null;
  if (entry && entry.lastSync) {
    sendToPorts(sidePanelPorts, entry.lastSync);
  } else {
    sendToPorts(sidePanelPorts, { type: "disconnected" });
  }
}

function refreshActiveTab() {
  if (!chrome.tabs || !chrome.tabs.query) return;
  chrome.tabs.query({ active: true, lastFocusedWindow: true }, (tabs) => {
    if (chrome.runtime.lastError || !tabs || !tabs[0]) return;
    activeTabId = typeof tabs[0].id === "number" ? tabs[0].id : null;
    pushActiveTabStateToSidePanels();
  });
}

if (chrome.tabs && chrome.tabs.onActivated) {
  chrome.tabs.onActivated.addListener((info) => {
    activeTabId = info.tabId;
    pushActiveTabStateToSidePanels();
  });
}

if (chrome.tabs && chrome.tabs.onRemoved) {
  chrome.tabs.onRemoved.addListener((tabId) => {
    if (biliTabs.has(tabId)) {
      const prev = biliTabs.get(tabId);
      biliTabs.delete(tabId);
      sendToPorts(mapTabPorts, { type: "disconnected", bvid: prev?.bvid });
      if (activeTabId === tabId) {
        sendToPorts(sidePanelPorts, { type: "disconnected", bvid: prev?.bvid });
      }
    }
  });
}

if (chrome.windows && chrome.windows.onFocusChanged) {
  chrome.windows.onFocusChanged.addListener((winId) => {
    if (winId === chrome.windows.WINDOW_ID_NONE) return;
    refreshActiveTab();
  });
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === "blackwater-bili") {
    const tabId = port.sender && port.sender.tab ? port.sender.tab.id : null;
    let activeBvid = null;

    port.onMessage.addListener((msg) => {
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "sync") {
        activeBvid = msg.bvid || activeBvid;
        if (typeof tabId === "number") {
          biliTabs.set(tabId, { bvid: activeBvid, lastSync: msg });
          setTabBadge(tabId, true);
        }
        // Always relay to standalone map tabs
        sendToPorts(mapTabPorts, msg);
        // Relay to Side Panel when this tab is the active tab (or if activeTabId not yet resolved)
        if (activeTabId === null || tabId === activeTabId) {
          if (activeTabId === null && typeof tabId === "number") {
            activeTabId = tabId;
          }
          sendToPorts(sidePanelPorts, msg);
        }
      }
    });

    port.onDisconnect.addListener(() => {
      if (typeof tabId === "number") {
        biliTabs.delete(tabId);
        setTabBadge(tabId, false);
      }
      if (activeBvid) {
        sendToPorts(mapTabPorts, { type: "disconnected", bvid: activeBvid });
        if (tabId === activeTabId) {
          sendToPorts(sidePanelPorts, { type: "disconnected", bvid: activeBvid });
        }
      }
    });
  } else if (port.name === "blackwater-sidepanel") {
    sidePanelPorts.add(port);
    try {
      port.postMessage({ type: "hello", version: EXT_VERSION });
    } catch {
      sidePanelPorts.delete(port);
      return;
    }
    refreshActiveTab();

    port.onMessage.addListener((msg) => {
      if (msg && msg.type === "request-sync") {
        refreshActiveTab();
      }
    });

    port.onDisconnect.addListener(() => {
      sidePanelPorts.delete(port);
    });
  } else if (port.name === "blackwater-map") {
    mapTabPorts.add(port);
    try {
      port.postMessage({ type: "hello", version: EXT_VERSION });
      const activeEntry = typeof activeTabId === "number" ? biliTabs.get(activeTabId) : null;
      const fallbackEntry = activeEntry || biliTabs.values().next().value;
      if (fallbackEntry && fallbackEntry.lastSync) {
        port.postMessage(fallbackEntry.lastSync);
      }
    } catch {
      mapTabPorts.delete(port);
      return;
    }

    port.onDisconnect.addListener(() => {
      mapTabPorts.delete(port);
    });
  }
});
