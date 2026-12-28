// Non-persistent lightweight badge updater for Cookies Editor Pro (Safari MV3).
// All interactive cookie read/write/inject/delete operations run directly in popup.js
// so iOS Safari background suspension can never interrupt user actions.

const api = typeof browser !== "undefined" ? browser : chrome;

async function updateBadgeForTab(tabId, url) {
  try {
    if (!tabId || !url || !/^https?:/i.test(url)) {
      await api.action.setBadgeText({ tabId, text: "" });
      return;
    }
    const stored = await api.storage.local.get(["showBadge", "extensionEnabled", "pausedHosts"]);
    if (stored.extensionEnabled === false || stored.showBadge === false) {
      await api.action.setBadgeText({ tabId, text: "" });
      return;
    }
    const host = new URL(url).hostname;
    const paused = Array.isArray(stored.pausedHosts) ? stored.pausedHosts : [];
    if (paused.includes(host)) {
      await api.action.setBadgeText({ tabId, text: "OFF" });
      await api.action.setBadgeBackgroundColor({ tabId, color: "#64748B" });
      return;
    }
    const cookies = await api.cookies.getAll({ url });
    const count = cookies ? cookies.length : 0;
    await api.action.setBadgeText({ tabId, text: count > 0 ? String(Math.min(count, 999)) : "" });
    await api.action.setBadgeBackgroundColor({ tabId, color: "#F59E0B" });
  } catch (_err) {
    // Ignore restricted/internal tabs silently
  }
}

try {
  api.tabs.onActivated.addListener(async (info) => {
    try {
      const tab = await api.tabs.get(info.tabId);
      if (tab) await updateBadgeForTab(tab.id, tab.url);
    } catch (_err) {}
  });
  api.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status === "complete" && tab && tab.url) {
      updateBadgeForTab(tabId, tab.url);
    }
  });
  api.cookies.onChanged.addListener(async () => {
    try {
      const tabs = await api.tabs.query({ active: true, currentWindow: true });
      if (tabs[0]) await updateBadgeForTab(tabs[0].id, tabs[0].url);
    } catch (_err) {}
  });
} catch (_err) {}
