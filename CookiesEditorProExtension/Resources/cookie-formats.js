(function (root) {
  "use strict";

  function parseExpiration(raw) {
    if (raw === undefined || raw === null || raw === "" || raw === 0 || raw === "0") {
      return undefined;
    }
    if (typeof raw === "number") {
      if (!Number.isFinite(raw) || raw <= 0) return undefined;
      return raw > 1e12 ? raw / 1000 : raw;
    }
    const str = String(raw).trim();
    if (!str || str.toLowerCase() === "session") return undefined;
    const asNum = Number(str);
    if (Number.isFinite(asNum)) {
      if (asNum <= 0) return undefined;
      return asNum > 1e12 ? asNum / 1000 : asNum;
    }
    const ms = Date.parse(str);
    if (Number.isFinite(ms) && ms > 0) return ms / 1000;
    return undefined;
  }

  function normalizeSameSite(raw) {
    if (raw === undefined || raw === null) return undefined;
    const s = String(raw).trim().toLowerCase();
    if (!s || s === "unspecified" || s === "default" || s === "auto") return undefined;
    if (s === "none" || s === "no_restriction" || s === "norestriction") return "no_restriction";
    if (s === "lax") return "lax";
    if (s === "strict") return "strict";
    return undefined;
  }

  function exportSameSite(raw, style) {
    const norm = normalizeSameSite(raw);
    if (!norm) return style === "header" ? "" : "unspecified";
    if (style === "header") {
      if (norm === "no_restriction") return "None";
      return norm.charAt(0).toUpperCase() + norm.slice(1);
    }
    return norm;
  }

  function normalizeDomain(raw, fallbackHost) {
    const d = (raw || "").trim().replace(/^https?:\/\//i, "").split("/")[0].split(":")[0];
    if (!d) return fallbackHost || "";
    return d;
  }

  function normalizeCookie(raw, fallbackHost, fallbackSecure) {
    if (!raw || typeof raw !== "object") return null;
    const name = String(raw.name ?? raw.key ?? "").trim();
    if (!name) return null;
    const value = raw.value === undefined || raw.value === null ? "" : String(raw.value);

    const isHostPrefix = name.startsWith("__Host-");
    const isSecurePrefix = name.startsWith("__Secure-");

    let domain = normalizeDomain(raw.domain, fallbackHost);
    let hostOnly = raw.hostOnly !== undefined ? Boolean(raw.hostOnly) : !domain.startsWith(".");
    let path = String(raw.path || "/").trim() || "/";
    if (!path.startsWith("/")) path = "/" + path;

    let sameSite = normalizeSameSite(raw.sameSite);
    let secure = raw.secure !== undefined ? Boolean(raw.secure) : Boolean(fallbackSecure);
    let httpOnly = Boolean(raw.httpOnly);

    const exp = parseExpiration(raw.expirationDate ?? raw.expires ?? raw.expiry ?? raw.expiration);
    const session = raw.session !== undefined ? Boolean(raw.session) : exp === undefined;

    if (sameSite === "no_restriction") {
      secure = true;
    }
    if (isSecurePrefix) {
      secure = true;
    }
    if (isHostPrefix) {
      secure = true;
      path = "/";
      hostOnly = true;
      domain = fallbackHost || domain.replace(/^\./, "");
    }

    return {
      name,
      value,
      domain: hostOnly ? domain.replace(/^\./, "") : domain,
      hostOnly,
      path,
      secure,
      httpOnly,
      sameSite,
      session,
      expirationDate: session ? undefined : exp,
      storeId: raw.storeId || undefined
    };
  }

  function parseJSON(text, fallbackHost, fallbackSecure) {
    const parsed = JSON.parse(text);
    let list = [];
    if (Array.isArray(parsed)) {
      list = parsed;
    } else if (parsed && typeof parsed === "object") {
      if (Array.isArray(parsed.cookies)) {
        list = parsed.cookies;
      } else if (parsed.name !== undefined && parsed.value !== undefined) {
        list = [parsed];
      } else {
        // Key-Value map: { "sid": "abc", "theme": "dark" }
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
            list.push({
              name: k,
              value: String(v),
              domain: fallbackHost,
              path: "/",
              secure: Boolean(fallbackSecure),
              hostOnly: true
            });
          } else if (v && typeof v === "object") {
            list.push(Object.assign({ name: k }, v));
          }
        }
      }
    }
    return list
      .map((item) => normalizeCookie(item, fallbackHost, fallbackSecure))
      .filter(Boolean);
  }

  function parseNetscape(text, fallbackHost, fallbackSecure) {
    const out = [];
    const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
    for (const rawLine of lines) {
      let line = rawLine.trim();
      if (!line) continue;
      let httpOnly = false;
      if (line.startsWith("#HttpOnly_")) {
        httpOnly = true;
        line = line.slice("#HttpOnly_".length);
      } else if (line.startsWith("#")) {
        continue;
      }
      const cols = line.split("\t");
      if (cols.length < 7) continue;
      const domain = cols[0].trim();
      const includeSub = cols[1].trim().toUpperCase() === "TRUE";
      const path = cols[2].trim() || "/";
      const secure = cols[3].trim().toUpperCase() === "TRUE";
      const expRaw = cols[4].trim();
      const name = cols[5].trim();
      const value = cols.slice(6).join("\t");
      if (!name) continue;
      const c = normalizeCookie(
        {
          name,
          value,
          domain: includeSub && !domain.startsWith(".") ? "." + domain : domain,
          hostOnly: !includeSub,
          path,
          secure,
          httpOnly,
          expirationDate: parseExpiration(expRaw)
        },
        fallbackHost,
        fallbackSecure
      );
      if (c) out.push(c);
    }
    return out;
  }

  function parseHeaderString(text, fallbackHost, fallbackSecure) {
    let cleaned = text.trim();
    cleaned = cleaned.replace(/^cookie\s*:\s*/i, "").trim();
    if (!cleaned) return [];
    const out = [];
    for (const part of cleaned.split(";")) {
      const pair = part.trim();
      if (!pair) continue;
      const eq = pair.indexOf("=");
      if (eq <= 0) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      const c = normalizeCookie(
        { name, value, domain: fallbackHost, hostOnly: true, path: "/", secure: Boolean(fallbackSecure) },
        fallbackHost,
        fallbackSecure
      );
      if (c) out.push(c);
    }
    return out;
  }

  function parseSetCookieLines(text, fallbackHost, fallbackSecure) {
    const out = [];
    const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
    for (const raw of lines) {
      let line = raw.trim();
      if (!line) continue;
      line = line.replace(/^set-cookie\s*:\s*/i, "").trim();
      const parts = line.split(";");
      const first = (parts[0] || "").trim();
      const eq = first.indexOf("=");
      if (eq <= 0) continue;
      const obj = {
        name: first.slice(0, eq).trim(),
        value: first.slice(eq + 1).trim(),
        domain: fallbackHost,
        hostOnly: true,
        path: "/",
        secure: false,
        httpOnly: false
      };
      for (let i = 1; i < parts.length; i++) {
        const attr = parts[i].trim();
        if (!attr) continue;
        const aeq = attr.indexOf("=");
        const k = (aeq > 0 ? attr.slice(0, aeq) : attr).trim().toLowerCase();
        const v = aeq > 0 ? attr.slice(aeq + 1).trim() : "";
        if (k === "domain" && v) {
          obj.domain = v;
          obj.hostOnly = false;
        } else if (k === "path" && v) {
          obj.path = v;
        } else if (k === "secure") {
          obj.secure = true;
        } else if (k === "httponly") {
          obj.httpOnly = true;
        } else if (k === "samesite") {
          obj.sameSite = v;
        } else if (k === "max-age") {
          const secs = Number(v);
          if (Number.isFinite(secs)) {
            obj.expirationDate = Math.floor(Date.now() / 1000) + secs;
          }
        } else if (k === "expires" && !obj.expirationDate) {
          obj.expirationDate = parseExpiration(v);
        }
      }
      const c = normalizeCookie(obj, fallbackHost, fallbackSecure);
      if (c) out.push(c);
    }
    return out;
  }

  function parseCurl(text, fallbackHost, fallbackSecure) {
    const out = [];
    const patterns = [
      /(?:-b|--cookie)\s+(['"])([\s\S]*?)\1/gi,
      /(?:-H|--header)\s+(['"])\s*cookie\s*:\s*([\s\S]*?)\1/gi
    ];
    for (const re of patterns) {
      let m;
      while ((m = re.exec(text)) !== null) {
        const extracted = parseHeaderString(m[2], fallbackHost, fallbackSecure);
        out.push(...extracted);
      }
    }
    return out;
  }

  function detectFormat(text) {
    const t = text.trim();
    if (!t) return "header";
    if (t.startsWith("[") || t.startsWith("{")) return "json";
    if (/^\s*curl\s+/i.test(t)) return "curl";
    if (/^set-cookie\s*:/im.test(t)) return "setcookie";
    if (/^#HttpOnly_/m.test(t) || /^[^\n#]+\t(?:TRUE|FALSE)\t[^\t]+\t(?:TRUE|FALSE)\t/m.test(t)) {
      return "netscape";
    }
    return "header";
  }

  function parseAuto(text, format, fallbackHost, fallbackSecure) {
    const chosen = !format || format === "auto" ? detectFormat(text) : format;
    if (chosen === "json") return { format: "json", cookies: parseJSON(text, fallbackHost, fallbackSecure) };
    if (chosen === "netscape") return { format: "netscape", cookies: parseNetscape(text, fallbackHost, fallbackSecure) };
    if (chosen === "setcookie") return { format: "setcookie", cookies: parseSetCookieLines(text, fallbackHost, fallbackSecure) };
    if (chosen === "curl") {
      const parsed = parseCurl(text, fallbackHost, fallbackSecure);
      if (parsed.length) return { format: "curl", cookies: parsed };
      return { format: "header", cookies: parseHeaderString(text, fallbackHost, fallbackSecure) };
    }
    return { format: "header", cookies: parseHeaderString(text, fallbackHost, fallbackSecure) };
  }

  function exportCookies(cookies, format) {
    const list = Array.isArray(cookies) ? cookies : [];
    if (format === "json") {
      const mapped = list.map((c) => {
        const o = {
          domain: c.domain || "",
          hostOnly: Boolean(c.hostOnly),
          httpOnly: Boolean(c.httpOnly),
          name: c.name,
          path: c.path || "/",
          sameSite: exportSameSite(c.sameSite, "json"),
          secure: Boolean(c.secure),
          session: c.expirationDate === undefined || c.expirationDate === null || Boolean(c.session),
          value: c.value
        };
        if (!o.session && c.expirationDate) o.expirationDate = Number(c.expirationDate);
        if (c.storeId) o.storeId = c.storeId;
        return o;
      });
      return JSON.stringify(mapped, null, 2);
    }

    if (format === "json_min") {
      const map = {};
      for (const c of list) map[c.name] = c.value;
      return JSON.stringify(map, null, 2);
    }

    if (format === "netscape") {
      const lines = [
        "# Netscape HTTP Cookie File",
        "# Exported by Cookies Editor Pro for Safari",
        ""
      ];
      for (const c of list) {
        const rawDomain = c.domain || "";
        const includeSub = !c.hostOnly && rawDomain.startsWith(".");
        const domainField = c.httpOnly ? "#HttpOnly_" + rawDomain : rawDomain;
        const exp = c.expirationDate && !c.session ? Math.floor(Number(c.expirationDate)) : 0;
        lines.push([
          domainField,
          includeSub ? "TRUE" : "FALSE",
          c.path || "/",
          c.secure ? "TRUE" : "FALSE",
          String(exp),
          c.name,
          c.value
        ].join("\t"));
      }
      return lines.join("\n") + "\n";
    }

    if (format === "setcookie") {
      return list.map((c) => {
        const parts = [`${c.name}=${c.value}`];
        if (c.domain && !c.hostOnly) parts.push(`Domain=${c.domain}`);
        parts.push(`Path=${c.path || "/"}`);
        if (c.expirationDate && !c.session) {
          parts.push(`Expires=${new Date(Number(c.expirationDate) * 1000).toUTCString()}`);
        }
        if (c.secure) parts.push("Secure");
        if (c.httpOnly) parts.push("HttpOnly");
        const ss = exportSameSite(c.sameSite, "header");
        if (ss) parts.push(`SameSite=${ss}`);
        return "Set-Cookie: " + parts.join("; ");
      }).join("\n");
    }

    // Default: HTTP Cookie header string
    return list.map((c) => `${c.name}=${c.value}`).join("; ");
  }

  root.CookieFormats = {
    parseExpiration,
    normalizeSameSite,
    normalizeCookie,
    detectFormat,
    parseAuto,
    exportCookies
  };
})(typeof window !== "undefined" ? window : globalThis);
