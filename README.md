# Cookies Editor Pro (iOS & iPadOS Safari Web Extension)

Native SwiftUI companion app + Manifest V3 Safari Web Extension (`iOS/iPadOS 16.0+`) for viewing, editing, injecting, deleting, importing, and exporting cookies reliably across websites in Safari.

## Features
- **Enable / Disable Anywhere**: Toggle on/off inside Safari Extensions settings, globally inside the extension settings sheet, or pause/resume per website directly from the toolbar popup.
- **Dual-Engine Cookie Injection**: Uses Safari's `browser.cookies` API (supports `HttpOnly`, `Secure`, `SameSite`, `HostOnly`, `Expiration`, and `storeId` for Private Browsing/profiles) with a 6-step normalization retry chain (RFC 6265bis `__Host-`/`__Secure-`, `SameSite=None` -> `Secure`, millisecond/ISO expiry conversion, parent-domain traversal) plus `document.cookie` DOM fallback via `browser.scripting.executeScript`.
- **No Background Suspension Bugs**: All interactive cookie reads, edits, injections, imports, and deletions run directly in `popup.js` — never blocked when iOS Safari suspends MV3 background scripts.
- **Multi-Format Import & Export** (inside Safari AND offline in the companion app):
  - JSON (Full — Cookie-Editor / EditThisCookie / Chrome DevTools compatible)
  - JSON (Minimal Key-Value Map)
  - Netscape HTTP Cookie File (`cookies.txt`, including `#HttpOnly_`)
  - HTTP `Cookie:` Header string
  - `Set-Cookie:` header lines
  - cURL (`-b` / `-H "Cookie: ..."`) import
- **100% On-Device**: Zero tracking, zero telemetry, zero remote servers.

## Important Sideloading Note
Because **Cookies Editor Pro** embeds a real Safari Web Extension (`.appex`), sign **both** `CookiesEditorPro.app` and `PlugIns/CookiesEditorProExtension.appex` together with a valid certificate/provisioning profile (Xcode, AltStore, SideStore, or ESign with extension support). LiveContainer cannot register Safari app extensions.
