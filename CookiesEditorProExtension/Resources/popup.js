(function () {
  "use strict";

  const api = typeof browser !== "undefined" ? browser : chrome;

  const state = {
    tab: null,
    url: null,
    host: "",
    isHttp: false,
    storeId: undefined,
    cookies: [],
    filter: "all",
    search: "",
    includeSubdomains: true,
    extensionEnabled: true,
    pausedHosts: [],
    showBadge: true,
    defaultReload: true,
    editingCookie: null,
    exportFormat: "json"
  };

  const $ = (id) => document.getElementById(id);

  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.add("hidden"), 2500);
  }

  function showNotice(msg, isWarn) {
    const el = $("statusNotice");
    if (!msg) {
      el.classList.add("hidden");
      el.textContent = "";
      return;
    }
    el.textContent = msg;
    el.classList.toggle("banner-warn", Boolean(isWarn));
    el.classList.remove("hidden");
  }

  function getParentDomains(hostname) {
    const clean = (hostname || "").toLowerCase().replace(/^\./, "");
    if (!clean) return [];
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(clean) || clean === "localhost") return [clean];
    const parts = clean.split(".");
    const out = [];
    for (let i = 0; i <= parts.length - 2; i++) {
      out.push(parts.slice(i).join("."));
    }
    return out;
  }

  function getRootDomain(hostname) {
    const list = getParentDomains(hostname);
    if (list.length === 0) return hostname;
    // Handle common two-level public suffixes like .co.uk, .com.au, .co.in
    const twoLevel = /\.(co|com|org|net|gov|ac|edu)\.[a-z]{2}$/i;
    if (twoLevel.test(hostname) && list.length >= 2) {
      return list[list.length - 2];
    }
    return list[list.length - 1];
  }

  function cookieKey(c) {
    return `${c.name}||${(c.domain || "").replace(/^\./, "").toLowerCase()}||${c.path || "/"}`;
  }

  function isSitePaused() {
    return !state.extensionEnabled || (state.host && state.pausedHosts.includes(state.host));
  }

  async function loadSettings() {
    try {
      const s = await api.storage.local.get([
        "extensionEnabled",
        "pausedHosts",
        "showBadge",
        "includeSubdomains",
        "defaultReload"
      ]);
      state.extensionEnabled = s.extensionEnabled !== false;
      state.pausedHosts = Array.isArray(s.pausedHosts) ? s.pausedHosts : [];
      state.showBadge = s.showBadge !== false;
      state.includeSubdomains = s.includeSubdomains !== false;
      state.defaultReload = s.defaultReload !== false;
    } catch (_err) {}
    syncSettingsUI();
  }

  async function saveSettings() {
    try {
      await api.storage.local.set({
        extensionEnabled: state.extensionEnabled,
        pausedHosts: state.pausedHosts,
        showBadge: state.showBadge,
        includeSubdomains: state.includeSubdomains,
        defaultReload: state.defaultReload
      });
    } catch (_err) {}
    syncSettingsUI();
    updateBadge();
  }

  function syncSettingsUI() {
    const paused = isSitePaused();
    $("toggleEnabledBtn").classList.toggle("paused", paused);
    $("disabledBanner").classList.toggle("hidden", !paused);
    $("disabledBannerText").textContent = !state.extensionEnabled
      ? "Cookies Editor Pro is disabled globally."
      : `Paused on ${state.host || "this site"}.`;
    $("scopeToggleBtn").classList.toggle("active", state.includeSubdomains);
    $("sGlobalEnabled").checked = state.extensionEnabled;
    $("sSitePaused").checked = Boolean(state.host && state.pausedHosts.includes(state.host));
    $("sShowBadge").checked = state.showBadge;
    $("sDefaultSubdomains").checked = state.includeSubdomains;
    $("sDefaultReload").checked = state.defaultReload;
    $("optReloadAfter").checked = state.defaultReload;
  }

  async function updateBadge() {
    try {
      if (!state.tab || !state.tab.id || !state.isHttp || !state.showBadge || !state.extensionEnabled) {
        await api.action.setBadgeText({ tabId: state.tab?.id, text: "" });
        return;
      }
      if (state.pausedHosts.includes(state.host)) {
        await api.action.setBadgeText({ tabId: state.tab.id, text: "OFF" });
        await api.action.setBadgeBackgroundColor({ tabId: state.tab.id, color: "#64748B" });
        return;
      }
      const n = state.cookies.length;
      await api.action.setBadgeText({ tabId: state.tab.id, text: n > 0 ? String(Math.min(n, 999)) : "" });
      await api.action.setBadgeBackgroundColor({ tabId: state.tab.id, color: "#F59E0B" });
    } catch (_err) {}
  }

  async function resolveActiveTab() {
    const tabs = await api.tabs.query({ active: true, currentWindow: true });
    const tab = tabs && tabs[0];
    state.tab = tab || null;
    if (!tab || !tab.url) {
      state.url = null;
      state.host = "";
      state.isHttp = false;
      $("domainLabel").textContent = "No active webpage";
      return;
    }
    try {
      const u = new URL(tab.url);
      state.url = u;
      state.host = u.hostname;
      state.isHttp = u.protocol === "http:" || u.protocol === "https:";
      $("domainLabel").textContent = state.isHttp ? state.host : `${u.protocol} page`;
    } catch (_err) {
      state.url = null;
      state.host = "";
      state.isHttp = false;
      $("domainLabel").textContent = "Unsupported tab";
    }

    // Resolve exact cookie store (Private Browsing / Safari Profiles support)
    try {
      if (api.cookies && api.cookies.getAllCookieStores) {
        const stores = await api.cookies.getAllCookieStores();
        const match = stores.find((st) => Array.isArray(st.tabIds) && st.tabIds.includes(tab.id));
        state.storeId = match ? match.id : undefined;
      }
    } catch (_err) {
      state.storeId = undefined;
    }
  }

  async function readDomCookiesFallback() {
    if (!state.tab || !state.tab.id || !state.isHttp || !api.scripting) return [];
    try {
      const res = await api.scripting.executeScript({
        target: { tabId: state.tab.id },
        func: () => document.cookie || ""
      });
      const raw = res && res[0] && typeof res[0].result === "string" ? res[0].result : "";
      if (!raw.trim()) return [];
      return raw.split(";").map((pair) => {
        const trimmed = pair.trim();
        const eq = trimmed.indexOf("=");
        if (eq <= 0) return null;
        return {
          name: trimmed.slice(0, eq).trim(),
          value: trimmed.slice(eq + 1).trim(),
          domain: state.host,
          hostOnly: true,
          path: "/",
          secure: state.url?.protocol === "https:",
          httpOnly: false,
          sameSite: "unspecified",
          session: true,
          source: "dom"
        };
      }).filter(Boolean);
    } catch (_err) {
      return [];
    }
  }

  async function loadCookies() {
    if (!state.isHttp || !state.url) {
      state.cookies = [];
      renderCookies();
      showNotice("Open an http:// or https:// website in Safari to manage its cookies.", true);
      return;
    }

    const map = new Map();
    let apiError = null;

    // Primary Engine: browser.cookies (reads HttpOnly, Secure, SameSite, Path, Expiry!)
    try {
      const urlQuery = { url: state.url.href };
      if (state.storeId) urlQuery.storeId = state.storeId;
      const direct = (await api.cookies.getAll(urlQuery)) || [];
      for (const c of direct) {
        c.source = "store";
        map.set(cookieKey(c), c);
      }

      if (state.includeSubdomains) {
        const root = getRootDomain(state.host);
        const candidates = new Set(getParentDomains(state.host));
        if (root) candidates.add(root);
        for (const dom of candidates) {
          try {
            const q = { domain: dom };
            if (state.storeId) q.storeId = state.storeId;
            const list = (await api.cookies.getAll(q)) || [];
            for (const c of list) {
              const k = cookieKey(c);
              if (!map.has(k)) {
                c.source = "store";
                map.set(k, c);
              }
            }
          } catch (_e) {}
        }
      }
    } catch (err) {
      apiError = err && err.message ? err.message : String(err);
    }

    // Secondary Fallback / Merge Engine: document.cookie from active page
    const domCookies = await readDomCookiesFallback();
    for (const dc of domCookies) {
      const existsByName = Array.from(map.values()).some((c) => c.name === dc.name);
      if (!existsByName) {
        map.set(cookieKey(dc), dc);
      }
    }

    state.cookies = Array.from(map.values()).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
    );

    if (apiError && state.cookies.length === 0) {
      showNotice(`Safari restricted cookie access on this page (${apiError}). Ensure "All Websites" is set to Allow in Safari Extensions settings.`, true);
    } else if (apiError) {
      showNotice("Using page DOM fallback (some HttpOnly cookies may be hidden until full website permission is allowed).", true);
    } else {
      showNotice("");
    }

    renderCookies();
    updateBadge();
  }

  function buildTargetURL(cookie, forceScheme) {
    const scheme = forceScheme || (cookie.secure ? "https:" : (state.url?.protocol || "https:"));
    let host = (cookie.domain || state.host || "").replace(/^\./, "").trim();
    if (!host) host = state.host;
    const path = (cookie.path || "/").startsWith("/") ? (cookie.path || "/") : "/" + cookie.path;
    return `${scheme}//${host}${path}`;
  }

  function cleanDetails(c, overrides = {}) {
    const isHostPrefix = c.name.startsWith("__Host-");
    const isSecurePrefix = c.name.startsWith("__Secure-");
    const hostOnly = isHostPrefix ? true : (overrides.hostOnly !== undefined ? overrides.hostOnly : Boolean(c.hostOnly));
    const secure = (isHostPrefix || isSecurePrefix || c.sameSite === "no_restriction") ? true : (overrides.secure !== undefined ? overrides.secure : Boolean(c.secure));
    const path = isHostPrefix ? "/" : ((c.path || "/").startsWith("/") ? (c.path || "/") : "/" + c.path);
    const domain = overrides.domain !== undefined ? overrides.domain : (hostOnly ? undefined : c.domain);
    const url = overrides.url || buildTargetURL(Object.assign({}, c, { secure, domain: domain || state.host, path }), overrides.forceScheme);

    const details = {
      url,
      name: c.name,
      value: c.value,
      path,
      secure,
      httpOnly: Boolean(c.httpOnly)
    };
    if (!hostOnly && domain) {
      details.domain = domain;
    }
    if (overrides.includeSameSite !== false && c.sameSite && c.sameSite !== "unspecified") {
      details.sameSite = c.sameSite;
    }
    if (!c.session && c.expirationDate && Number(c.expirationDate) > 0) {
      details.expirationDate = Math.floor(Number(c.expirationDate));
    }
    if (state.storeId && overrides.includeStore !== false) {
      details.storeId = state.storeId;
    }
    return details;
  }

  async function setViaDomFallback(c) {
    if (!state.tab || !state.tab.id || !api.scripting) {
      throw new Error("DOM injection unavailable on this tab");
    }
    if (c.httpOnly) {
      throw new Error("HttpOnly cookie cannot be set via DOM fallback");
    }
    const cookieParts = [`${c.name}=${c.value}`, `Path=${c.path || "/"}`];
    if (!c.hostOnly && c.domain && c.domain.replace(/^\./, "") !== state.host) {
      cookieParts.push(`Domain=${c.domain}`);
    }
    if (!c.session && c.expirationDate && Number(c.expirationDate) > 0) {
      cookieParts.push(`Expires=${new Date(Number(c.expirationDate) * 1000).toUTCString()}`);
    }
    if (c.secure) cookieParts.push("Secure");
    if (c.sameSite === "no_restriction") cookieParts.push("SameSite=None");
    else if (c.sameSite === "lax") cookieParts.push("SameSite=Lax");
    else if (c.sameSite === "strict") cookieParts.push("SameSite=Strict");
    const expr = cookieParts.join("; ");

    await api.scripting.executeScript({
      target: { tabId: state.tab.id },
      func: (str) => { document.cookie = str; },
      args: [expr]
    });
  }

  /// Multi-stage smart cookie injection that resolves Safari/iOS domain, SameSite, scheme, and storeId quirks!
  async function setCookieSmart(rawCookie, forceCurrentHost) {
    const c = CookieFormats.normalizeCookie(rawCookie, state.host, state.url?.protocol === "https:");
    if (!c) return { ok: false, method: "none", error: "Invalid cookie entry" };

    if (forceCurrentHost && state.host) {
      const bareCookie = (c.domain || "").replace(/^\./, "").toLowerCase();
      const bareHost = state.host.toLowerCase();
      if (!bareCookie || (!bareHost.endsWith(bareCookie) && !bareCookie.endsWith(bareHost))) {
        c.domain = state.host;
        c.hostOnly = true;
      }
    }

    const attempts = [
      () => cleanDetails(c),
      () => cleanDetails(c, { includeSameSite: false }),
      () => cleanDetails(c, { includeSameSite: false, includeStore: false }),
      () => cleanDetails(c, { hostOnly: true, domain: undefined, url: `${state.url?.protocol || "https:"}//${state.host}${c.path || "/"}`, includeSameSite: false }),
      () => {
        const root = getRootDomain(state.host);
        return cleanDetails(c, { hostOnly: false, domain: root ? `.${root}` : undefined, includeSameSite: false, includeStore: false });
      },
      () => cleanDetails(c, { hostOnly: true, domain: undefined, forceScheme: c.secure ? "https:" : "http:", includeSameSite: false, includeStore: false })
    ];

    let lastErr = "";
    for (let i = 0; i < attempts.length; i++) {
      try {
        const details = attempts[i]();
        const result = await api.cookies.set(details);
        if (result) {
          return { ok: true, method: i === 0 ? "direct" : `retry_${i}`, cookie: result };
        }
      } catch (err) {
        lastErr = err && err.message ? err.message : String(err);
      }
    }

    // Final fallback: document.cookie injection for non-HttpOnly cookies
    try {
      await setViaDomFallback(c);
      return { ok: true, method: "dom" };
    } catch (domErr) {
      const domMsg = domErr && domErr.message ? domErr.message : String(domErr);
      return { ok: false, method: "failed", error: lastErr || domMsg };
    }
  }

  async function removeCookieSmart(c) {
    const bareDom = (c.domain || state.host).replace(/^\./, "");
    const path = c.path || "/";
    const urls = Array.from(new Set([
      `https://${bareDom}${path}`,
      `http://${bareDom}${path}`,
      state.host ? `https://${state.host}${path}` : "",
      state.host ? `http://${state.host}${path}` : ""
    ].filter(Boolean)));

    let removed = false;
    for (const u of urls) {
      try {
        const q = { url: u, name: c.name };
        if (state.storeId) q.storeId = state.storeId;
        const r = await api.cookies.remove(q);
        if (r) removed = true;
      } catch (_e) {}
      try {
        const r2 = await api.cookies.remove({ url: u, name: c.name });
        if (r2) removed = true;
      } catch (_e) {}
    }

    // DOM removal fallback for JS-accessible cookies (both host & .parent domain)
    if (state.tab && state.tab.id && api.scripting) {
      try {
        const root = getRootDomain(state.host);
        await api.scripting.executeScript({
          target: { tabId: state.tab.id },
          func: (name, p, dom, rootDom) => {
            document.cookie = `${name}=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=${p}`;
            document.cookie = `${name}=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/`;
            if (dom) document.cookie = `${name}=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Domain=${dom}; Path=${p}`;
            if (rootDom) document.cookie = `${name}=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Domain=.${rootDom}; Path=/`;
          },
          args: [c.name, path, c.domain || "", root || ""]
        });
        removed = true;
      } catch (_e) {}
    }
    return removed;
  }

  function filteredCookies() {
    const q = state.search.trim().toLowerCase();
    return state.cookies.filter((c) => {
      if (state.filter === "httpOnly" && !c.httpOnly) return false;
      if (state.filter === "secure" && !c.secure) return false;
      if (state.filter === "session" && !(c.session || !c.expirationDate)) return false;
      if (state.filter === "dom" && c.source !== "dom") return false;
      if (!q) return true;
      return (c.name || "").toLowerCase().includes(q) || (c.value || "").toLowerCase().includes(q);
    });
  }

  function formatExpiryShort(c) {
    if (c.session || !c.expirationDate) return "Session";
    const d = new Date(Number(c.expirationDate) * 1000);
    if (isNaN(d.getTime())) return "Session";
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "2-digit" });
  }

  function renderCookies() {
    $("countAll").textContent = String(state.cookies.length);
    const list = filteredCookies();
    const container = $("cookieList");
    container.innerHTML = "";

    if (!state.isHttp) {
      container.innerHTML = `<div class="empty-state"><div class="empty-title">Open a Website</div><div>Navigate to any http or https site in Safari to edit its cookies.</div></div>`;
      return;
    }

    if (list.length === 0) {
      container.innerHTML = `<div class="empty-state"><div class="empty-title">No Cookies Found</div><div>Tap <strong>+ Add</strong> or <strong>Import</strong> to inject cookies for ${escapeHtml(state.host)}.</div></div>`;
      return;
    }

    for (const c of list) {
      const card = document.createElement("div");
      card.className = "cookie-card";

      const head = document.createElement("div");
      head.className = "cookie-head";
      const left = document.createElement("div");
      const nameEl = document.createElement("div");
      nameEl.className = "cookie-name";
      nameEl.textContent = c.name;
      const domEl = document.createElement("div");
      domEl.className = "cookie-domain";
      domEl.textContent = `${c.domain || state.host}${c.path || "/"}`;
      left.appendChild(nameEl);
      left.appendChild(domEl);
      head.appendChild(left);

      const valEl = document.createElement("div");
      valEl.className = "cookie-val";
      valEl.textContent = c.value || "(empty)";

      const badges = document.createElement("div");
      badges.className = "badge-row";
      if (c.httpOnly) badges.appendChild(makeBadge("HttpOnly", "badge-http"));
      if (c.secure) badges.appendChild(makeBadge("Secure", "badge-secure"));
      if (c.sameSite && c.sameSite !== "unspecified") badges.appendChild(makeBadge(c.sameSite === "no_restriction" ? "None" : c.sameSite));
      badges.appendChild(makeBadge(formatExpiryShort(c)));
      if (c.source === "dom") badges.appendChild(makeBadge("DOM", "badge-dom"));

      const actions = document.createElement("div");
      actions.className = "card-actions";
      const copyBtn = document.createElement("button");
      copyBtn.className = "mini-btn";
      copyBtn.textContent = "Copy";
      copyBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        copyText(`${c.name}=${c.value}`, "Cookie copied");
      });
      const editBtn = document.createElement("button");
      editBtn.className = "mini-btn";
      editBtn.textContent = "Edit";
      editBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        openEditModal(c);
      });
      const delBtn = document.createElement("button");
      delBtn.className = "mini-btn danger";
      delBtn.textContent = "Del";
      delBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        if (isSitePaused()) {
          showToast("Enable extension on this site first");
          return;
        }
        await removeCookieSmart(c);
        showToast(`Deleted "${c.name}"`);
        await loadCookies();
      });
      actions.appendChild(copyBtn);
      actions.appendChild(editBtn);
      actions.appendChild(delBtn);
      badges.appendChild(actions);

      card.appendChild(head);
      card.appendChild(valEl);
      card.appendChild(badges);
      card.addEventListener("click", () => openEditModal(c));
      container.appendChild(card);
    }
  }

  function makeBadge(text, extraClass) {
    const s = document.createElement("span");
    s.className = "badge" + (extraClass ? " " + extraClass : "");
    s.textContent = text;
    return s;
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
    })[ch]);
  }

  function copyText(text, okMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => showToast(okMsg)).catch(() => fallbackCopy(text, okMsg));
    } else {
      fallbackCopy(text, okMsg);
    }
  }

  function fallbackCopy(text, okMsg) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); showToast(okMsg); } catch (_e) { showToast("Copy failed"); }
    ta.remove();
  }

  function openModal(id) { $(id).classList.remove("hidden"); }
  function closeModal(id) { $(id).classList.add("hidden"); }

  function toDatetimeLocal(unixSec) {
    if (!unixSec) return "";
    const d = new Date(Number(unixSec) * 1000);
    if (isNaN(d.getTime())) return "";
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function openEditModal(cookie) {
    state.editingCookie = cookie || null;
    $("editModalTitle").textContent = cookie ? "Edit Cookie" : "Add Cookie";
    $("deleteInModalBtn").classList.toggle("hidden", !cookie);
    $("fName").value = cookie ? cookie.name : "";
    $("fValue").value = cookie ? cookie.value : "";
    $("fDomain").value = cookie ? (cookie.domain || state.host) : state.host;
    $("fPath").value = cookie ? (cookie.path || "/") : "/";
    $("fSameSite").value = cookie && cookie.sameSite && cookie.sameSite !== "unspecified" ? cookie.sameSite : "";
    $("fSecure").checked = cookie ? Boolean(cookie.secure) : (state.url?.protocol === "https:");
    $("fHttpOnly").checked = cookie ? Boolean(cookie.httpOnly) : false;
    $("fHostOnly").checked = cookie ? Boolean(cookie.hostOnly) : true;
    const isSess = cookie ? (Boolean(cookie.session) || !cookie.expirationDate) : true;
    $("fSession").checked = isSess;
    $("fExpiry").value = isSess ? "" : toDatetimeLocal(cookie.expirationDate);
    openModal("editModal");
  }

  function renderExport() {
    $("exportText").value = CookieFormats.exportCookies(state.cookies, state.exportFormat);
  }

  async function toggleCurrentSitePaused() {
    if (!state.extensionEnabled) {
      state.extensionEnabled = true;
      await saveSettings();
      showToast("Cookies Editor Pro enabled");
      return;
    }
    if (!state.host) return;
    if (state.pausedHosts.includes(state.host)) {
      state.pausedHosts = state.pausedHosts.filter((h) => h !== state.host);
      showToast(`Enabled on ${state.host}`);
    } else {
      state.pausedHosts.push(state.host);
      showToast(`Paused on ${state.host}`);
    }
    await saveSettings();
  }

  async function init() {
    await loadSettings();
    await resolveActiveTab();
    syncSettingsUI();
    await loadCookies();

    // Event bindings
    $("refreshBtn").addEventListener("click", () => loadCookies());
    $("toggleEnabledBtn").addEventListener("click", () => toggleCurrentSitePaused());
    $("resumeBtn").addEventListener("click", () => toggleCurrentSitePaused());
    $("settingsBtn").addEventListener("click", () => { syncSettingsUI(); openModal("settingsModal"); });

    $("scopeToggleBtn").addEventListener("click", async () => {
      state.includeSubdomains = !state.includeSubdomains;
      await saveSettings();
      await loadCookies();
    });

    $("searchInput").addEventListener("input", (e) => {
      state.search = e.target.value || "";
      renderCookies();
    });

    document.querySelectorAll("[data-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-filter]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.filter = btn.getAttribute("data-filter");
        renderCookies();
      });
    });

    document.querySelectorAll("[data-close]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.getAttribute("data-close")));
    });

    document.querySelectorAll(".modal").forEach((m) => {
      m.addEventListener("click", (e) => { if (e.target === m) m.classList.add("hidden"); });
    });

    $("addBtn").addEventListener("click", () => {
      if (!state.isHttp) { showToast("Open a website first"); return; }
      openEditModal(null);
    });

    $("importBtn").addEventListener("click", () => {
      if (!state.isHttp) { showToast("Open a website first"); return; }
      $("importSummary").classList.add("hidden");
      openModal("importModal");
    });

    $("exportBtn").addEventListener("click", () => {
      renderExport();
      openModal("exportModal");
    });

    $("clearAllBtn").addEventListener("click", async () => {
      if (!state.isHttp || state.cookies.length === 0) { showToast("No cookies to clear"); return; }
      if (isSitePaused()) { showToast("Enable extension on this site first"); return; }
      let count = 0;
      for (const c of state.cookies) {
        if (await removeCookieSmart(c)) count++;
      }
      showToast(`Deleted ${count} cookies`);
      await loadCookies();
    });

    // Expiry presets in edit modal
    document.querySelectorAll("[data-exp]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const k = btn.getAttribute("data-exp");
        if (k === "session") {
          $("fSession").checked = true;
          $("fExpiry").value = "";
          return;
        }
        const now = Math.floor(Date.now() / 1000);
        const add = k === "1d" ? 86400 : (k === "30d" ? 86400 * 30 : 86400 * 365);
        $("fSession").checked = false;
        $("fExpiry").value = toDatetimeLocal(now + add);
      });
    });

    $("editForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (isSitePaused()) { showToast("Enable extension on this site first"); return; }
      const expStr = $("fExpiry").value;
      const isSess = $("fSession").checked || !expStr;
      const payload = {
        name: $("fName").value.trim(),
        value: $("fValue").value,
        domain: $("fDomain").value.trim() || state.host,
        path: $("fPath").value.trim() || "/",
        sameSite: $("fSameSite").value || undefined,
        secure: $("fSecure").checked,
        httpOnly: $("fHttpOnly").checked,
        hostOnly: $("fHostOnly").checked,
        session: isSess,
        expirationDate: isSess ? undefined : Math.floor(new Date(expStr).getTime() / 1000)
      };
      if (state.editingCookie && (state.editingCookie.name !== payload.name || state.editingCookie.domain !== payload.domain || state.editingCookie.path !== payload.path)) {
        await removeCookieSmart(state.editingCookie);
      }
      const res = await setCookieSmart(payload, false);
      if (res.ok) {
        closeModal("editModal");
        showToast(res.method === "dom" ? `Saved "${payload.name}" (DOM fallback)` : `Injected "${payload.name}"`);
        await loadCookies();
      } else {
        showToast(`Failed: ${res.error}`);
      }
    });

    $("deleteInModalBtn").addEventListener("click", async () => {
      if (!state.editingCookie) return;
      await removeCookieSmart(state.editingCookie);
      closeModal("editModal");
      showToast(`Deleted "${state.editingCookie.name}"`);
      await loadCookies();
    });

    // Import file loader
    $("importFile").addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => { $("importText").value = String(reader.result || ""); };
      reader.readAsText(file);
    });

    $("doImportBtn").addEventListener("click", async () => {
      if (isSitePaused()) { showToast("Enable extension on this site first"); return; }
      const raw = $("importText").value.trim();
      const summary = $("importSummary");
      if (!raw) {
        summary.textContent = "Paste cookies or pick a .json / .txt file first.";
        summary.classList.remove("hidden");
        return;
      }
      let parsed;
      try {
        parsed = CookieFormats.parseAuto(raw, $("importFormat").value, state.host, state.url?.protocol === "https:");
      } catch (err) {
        summary.textContent = `Could not parse input: ${err.message}`;
        summary.classList.remove("hidden");
        return;
      }
      if (!parsed.cookies.length) {
        summary.textContent = "No valid cookies detected in that input.";
        summary.classList.remove("hidden");
        return;
      }
      if ($("optClearBefore").checked) {
        for (const existing of state.cookies) {
          await removeCookieSmart(existing);
        }
      }
      const forceHost = $("optForceCurrentHost").checked;
      let okDirect = 0;
      let okRetry = 0;
      let okDom = 0;
      const failures = [];
      for (const c of parsed.cookies) {
        const res = await setCookieSmart(c, forceHost);
        if (res.ok) {
          if (res.method === "direct") okDirect++;
          else if (res.method === "dom") okDom++;
          else okRetry++;
        } else {
          failures.push(`${c.name}: ${res.error}`);
        }
      }
      const totalOk = okDirect + okRetry + okDom;
      const lines = [
        `Format detected: ${parsed.format.toUpperCase()}`,
        `Injected ${totalOk} of ${parsed.cookies.length} cookie(s) (${okDirect} direct · ${okRetry} normalized retry · ${okDom} DOM fallback)`
      ];
      if (failures.length) {
        lines.push(`Failed (${failures.length}): ${failures.slice(0, 4).join(" | ")}`);
      }
      summary.textContent = lines.join("\n");
      summary.classList.remove("hidden");
      showToast(`Injected ${totalOk}/${parsed.cookies.length} cookies`);
      await loadCookies();
      if ($("optReloadAfter").checked && totalOk > 0 && state.tab?.id) {
        try { await api.tabs.reload(state.tab.id); } catch (_e) {}
      }
    });

    // Export controls
    document.querySelectorAll("[data-efmt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-efmt]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.exportFormat = btn.getAttribute("data-efmt");
        renderExport();
      });
    });

    $("copyExportBtn").addEventListener("click", () => {
      copyText($("exportText").value, `Copied as ${state.exportFormat.toUpperCase()}`);
    });

    $("downloadExportBtn").addEventListener("click", () => {
      const content = $("exportText").value;
      const ext = state.exportFormat.startsWith("json") ? "json" : "txt";
      const fname = `cookies_${state.host || "export"}_${state.exportFormat}.${ext}`;
      const blob = new Blob([content], { type: ext === "json" ? "application/json" : "text/plain" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fname;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(`Exported ${fname}`);
    });

    // Settings controls
    $("sGlobalEnabled").addEventListener("change", (e) => {
      state.extensionEnabled = e.target.checked;
      saveSettings();
    });
    $("sSitePaused").addEventListener("change", (e) => {
      if (!state.host) return;
      if (e.target.checked) {
        if (!state.pausedHosts.includes(state.host)) state.pausedHosts.push(state.host);
      } else {
        state.pausedHosts = state.pausedHosts.filter((h) => h !== state.host);
      }
      saveSettings();
    });
    $("sShowBadge").addEventListener("change", (e) => {
      state.showBadge = e.target.checked;
      saveSettings();
    });
    $("sDefaultSubdomains").addEventListener("change", async (e) => {
      state.includeSubdomains = e.target.checked;
      await saveSettings();
      await loadCookies();
    });
    $("sDefaultReload").addEventListener("change", (e) => {
      state.defaultReload = e.target.checked;
      saveSettings();
    });
    $("resetPausedBtn").addEventListener("click", () => {
      state.pausedHosts = [];
      state.extensionEnabled = true;
      saveSettings();
      showToast("All site rules reset");
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
