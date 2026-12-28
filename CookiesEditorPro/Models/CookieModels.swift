import Foundation

enum CookieFormat: String, CaseIterable, Identifiable, Codable {
    case auto, json, jsonMinimal, netscape, header, setCookie, curl
    var id: String { rawValue }
    var label: String {
        switch self {
        case .auto: return "Auto"
        case .json: return "JSON (Full)"
        case .jsonMinimal: return "JSON Map"
        case .netscape: return "Netscape"
        case .header: return "Header"
        case .setCookie: return "Set-Cookie"
        case .curl: return "cURL"
        }
    }
    var fileExtension: String {
        switch self {
        case .json, .jsonMinimal: return "json"
        default: return "txt"
        }
    }
    static var exportFormats: [CookieFormat] {
        [.json, .jsonMinimal, .netscape, .header, .setCookie]
    }
}

struct CookieEntry: Identifiable, Codable, Hashable {
    var id: String = UUID().uuidString
    var name: String
    var value: String
    var domain: String
    var path: String = "/"
    var secure: Bool = true
    var httpOnly: Bool = false
    var hostOnly: Bool = true
    var sameSite: String = "unspecified"
    var session: Bool = true
    var expirationDate: Double? = nil
}

struct SavedCookieProfile: Identifiable, Codable, Hashable {
    var id: String = UUID().uuidString
    var name: String
    var domain: String
    var cookies: [CookieEntry]
    var savedAt: TimeInterval = Date().timeIntervalSince1970
}

enum CookieCodec {
    static func parse(text: String, format: CookieFormat = .auto, defaultDomain: String = "example.com") -> (detected: CookieFormat, cookies: [CookieEntry]) {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return (.header, []) }
        let chosen = format == .auto ? detectFormat(trimmed) : format
        switch chosen {
        case .json, .jsonMinimal:
            return (.json, parseJSON(trimmed, defaultDomain: defaultDomain))
        case .netscape:
            return (.netscape, parseNetscape(trimmed, defaultDomain: defaultDomain))
        case .setCookie:
            return (.setCookie, parseSetCookie(trimmed, defaultDomain: defaultDomain))
        case .curl:
            let c = parseCurl(trimmed, defaultDomain: defaultDomain)
            return c.isEmpty ? (.header, parseHeader(trimmed, defaultDomain: defaultDomain)) : (.curl, c)
        case .header, .auto:
            return (.header, parseHeader(trimmed, defaultDomain: defaultDomain))
        }
    }

    static func detectFormat(_ text: String) -> CookieFormat {
        if text.hasPrefix("[") || text.hasPrefix("{") { return .json }
        let lower = text.lowercased()
        if lower.hasPrefix("curl ") { return .curl }
        if lower.contains("set-cookie:") { return .setCookie }
        if text.contains("#HttpOnly_") || text.contains("\tTRUE\t") || text.contains("\tFALSE\t") {
            return .netscape
        }
        return .header
    }

    private static func parseJSON(_ text: String, defaultDomain: String) -> [CookieEntry] {
        guard let data = text.data(using: .utf8),
              let obj = try? JSONSerialization.jsonObject(with: data) else { return [] }
        var dicts: [[String: Any]] = []
        if let arr = obj as? [[String: Any]] {
            dicts = arr
        } else if let root = obj as? [String: Any] {
            if let nested = root["cookies"] as? [[String: Any]] {
                dicts = nested
            } else if root["name"] != nil && root["value"] != nil {
                dicts = [root]
            } else {
                var mapped: [CookieEntry] = []
                for (k, v) in root.sorted(by: { $0.key < $1.key }) {
                    mapped.append(CookieEntry(name: k, value: stringVal(v), domain: defaultDomain))
                }
                return mapped
            }
        }
        return dicts.compactMap { d in
            let name = stringVal(d["name"] ?? d["key"])
            guard !name.isEmpty else { return nil }
            let val = stringVal(d["value"])
            let dom = stringVal(d["domain"]).isEmpty ? defaultDomain : stringVal(d["domain"])
            let path = stringVal(d["path"]).isEmpty ? "/" : stringVal(d["path"])
            let isHost = name.hasPrefix("__Host-")
            let isSecPrefix = name.hasPrefix("__Secure-")
            let ssRaw = normalizeSameSite(stringVal(d["sameSite"]))
            var secure = boolVal(d["secure"], defaultValue: isHost || isSecPrefix)
            if ssRaw == "no_restriction" || isHost || isSecPrefix { secure = true }
            let httpOnly = boolVal(d["httpOnly"], defaultValue: false)
            let hostOnly = isHost ? true : boolVal(d["hostOnly"], defaultValue: !dom.hasPrefix("."))
            let exp = parseExp(d["expirationDate"] ?? d["expires"] ?? d["expiry"])
            let session = boolVal(d["session"], defaultValue: exp == nil)
            return CookieEntry(
                name: name,
                value: val,
                domain: hostOnly ? dom.trimmingCharacters(in: CharacterSet(charactersIn: ".")) : dom,
                path: isHost ? "/" : (path.hasPrefix("/") ? path : "/\(path)"),
                secure: secure,
                httpOnly: httpOnly,
                hostOnly: hostOnly,
                sameSite: ssRaw,
                session: session,
                expirationDate: session ? nil : exp
            )
        }
    }

    private static func parseNetscape(_ text: String, defaultDomain: String) -> [CookieEntry] {
        var out: [CookieEntry] = []
        let lines = text.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n")
        for raw in lines {
            var line = raw.trimmingCharacters(in: .whitespaces)
            if line.isEmpty { continue }
            var httpOnly = false
            if line.hasPrefix("#HttpOnly_") {
                httpOnly = true
                line = String(line.dropFirst("#HttpOnly_".count))
            } else if line.hasPrefix("#") {
                continue
            }
            let cols = line.components(separatedBy: "\t")
            guard cols.count >= 7 else { continue }
            let dom = cols[0].isEmpty ? defaultDomain : cols[0]
            let includeSub = cols[1].uppercased() == "TRUE"
            let path = cols[2].isEmpty ? "/" : cols[2]
            let secure = cols[3].uppercased() == "TRUE"
            let exp = parseExp(cols[4])
            let name = cols[5].trimmingCharacters(in: .whitespaces)
            guard !name.isEmpty else { continue }
            let value = cols[6...].joined(separator: "\t")
            out.append(CookieEntry(
                name: name,
                value: value,
                domain: includeSub && !dom.hasPrefix(".") ? ".\(dom)" : dom,
                path: path,
                secure: secure,
                httpOnly: httpOnly,
                hostOnly: !includeSub,
                sameSite: "unspecified",
                session: exp == nil,
                expirationDate: exp
            ))
        }
        return out
    }

    private static func parseHeader(_ text: String, defaultDomain: String) -> [CookieEntry] {
        var cleaned = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if let range = cleaned.range(of: "^cookie\\s*:\\s*", options: [.regularExpression, .caseInsensitive]) {
            cleaned.removeSubrange(range)
        }
        return cleaned.components(separatedBy: ";").compactMap { part in
            let p = part.trimmingCharacters(in: .whitespacesAndNewlines)
            guard let eq = p.firstIndex(of: "=") else { return nil }
            let name = String(p[..<eq]).trimmingCharacters(in: .whitespaces)
            guard !name.isEmpty else { return nil }
            let val = String(p[p.index(after: eq)...]).trimmingCharacters(in: .whitespaces)
            return CookieEntry(name: name, value: val, domain: defaultDomain)
        }
    }

    private static func parseSetCookie(_ text: String, defaultDomain: String) -> [CookieEntry] {
        var out: [CookieEntry] = []
        let lines = text.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n")
        for raw in lines {
            var line = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            if line.isEmpty { continue }
            if let range = line.range(of: "^set-cookie\\s*:\\s*", options: [.regularExpression, .caseInsensitive]) {
                line.removeSubrange(range)
            }
            let parts = line.components(separatedBy: ";")
            guard let first = parts.first, let eq = first.firstIndex(of: "=") else { continue }
            let name = String(first[..<eq]).trimmingCharacters(in: .whitespaces)
            guard !name.isEmpty else { continue }
            let value = String(first[first.index(after: eq)...]).trimmingCharacters(in: .whitespaces)
            var entry = CookieEntry(name: name, value: value, domain: defaultDomain, secure: false)
            for attrRaw in parts.dropFirst() {
                let attr = attrRaw.trimmingCharacters(in: .whitespaces)
                if let aeq = attr.firstIndex(of: "=") {
                    let k = String(attr[..<aeq]).lowercased()
                    let v = String(attr[attr.index(after: aeq)...]).trimmingCharacters(in: .whitespaces)
                    if k == "domain" && !v.isEmpty { entry.domain = v; entry.hostOnly = false }
                    else if k == "path" && !v.isEmpty { entry.path = v }
                    else if k == "samesite" { entry.sameSite = normalizeSameSite(v) }
                    else if k == "max-age", let secs = Double(v) {
                        entry.expirationDate = Date().timeIntervalSince1970 + secs
                        entry.session = false
                    } else if k == "expires", entry.expirationDate == nil, let e = parseExp(v) {
                        entry.expirationDate = e
                        entry.session = false
                    }
                } else {
                    let kl = attr.lowercased()
                    if kl == "secure" { entry.secure = true }
                    else if kl == "httponly" { entry.httpOnly = true }
                }
            }
            out.append(entry)
        }
        return out
    }

    private static func parseCurl(_ text: String, defaultDomain: String) -> [CookieEntry] {
        var out: [CookieEntry] = []
        let patterns = [
            "(?:-b|--cookie)\\s+['\"]([^'\"]+)['\"]",
            "(?:-H|--header)\\s+['\"]\\s*cookie\\s*:\\s*([^'\"]+)['\"]"
        ]
        for pat in patterns {
            guard let regex = try? NSRegularExpression(pattern: pat, options: [.caseInsensitive]) else { continue }
            let ns = text as NSString
            for m in regex.matches(in: text, range: NSRange(location: 0, length: ns.length)) {
                if m.numberOfRanges >= 2 {
                    let snippet = ns.substring(with: m.range(at: 1))
                    out.append(contentsOf: parseHeader(snippet, defaultDomain: defaultDomain))
                }
            }
        }
        return out
    }

    static func export(_ cookies: [CookieEntry], format: CookieFormat) -> String {
        switch format {
        case .json, .auto:
            let arr: [[String: Any]] = cookies.map { c in
                var d: [String: Any] = [
                    "name": c.name,
                    "value": c.value,
                    "domain": c.domain,
                    "path": c.path,
                    "secure": c.secure,
                    "httpOnly": c.httpOnly,
                    "hostOnly": c.hostOnly,
                    "sameSite": c.sameSite,
                    "session": c.session || c.expirationDate == nil
                ]
                if let exp = c.expirationDate, !c.session { d["expirationDate"] = exp }
                return d
            }
            if let data = try? JSONSerialization.data(withJSONObject: arr, options: [.prettyPrinted, .sortedKeys]),
               let str = String(data: data, encoding: .utf8) {
                return str
            }
            return "[]"
        case .jsonMinimal:
            var map: [String: String] = [:]
            for c in cookies { map[c.name] = c.value }
            if let data = try? JSONSerialization.data(withJSONObject: map, options: [.prettyPrinted, .sortedKeys]),
               let str = String(data: data, encoding: .utf8) {
                return str
            }
            return "{}"
        case .netscape:
            var lines = ["# Netscape HTTP Cookie File", "# Exported by Cookies Editor Pro", ""]
            for c in cookies {
                let dom = c.httpOnly ? "#HttpOnly_\(c.domain)" : c.domain
                let incSub = (!c.hostOnly && c.domain.hasPrefix(".")) ? "TRUE" : "FALSE"
                let exp = (c.expirationDate != nil && !c.session) ? String(Int(c.expirationDate!)) : "0"
                lines.append([dom, incSub, c.path, c.secure ? "TRUE" : "FALSE", exp, c.name, c.value].joined(separator: "\t"))
            }
            return lines.joined(separator: "\n") + "\n"
        case .setCookie:
            let df = DateFormatter()
            df.locale = Locale(identifier: "en_US_POSIX")
            df.timeZone = TimeZone(secondsFromGMT: 0)
            df.dateFormat = "EEE, dd MMM yyyy HH:mm:ss 'GMT'"
            return cookies.map { c in
                var parts = ["\(c.name)=\(c.value)"]
                if !c.hostOnly && !c.domain.isEmpty { parts.append("Domain=\(c.domain)") }
                parts.append("Path=\(c.path)")
                if let exp = c.expirationDate, !c.session {
                    parts.append("Expires=\(df.string(from: Date(timeIntervalSince1970: exp)))")
                }
                if c.secure { parts.append("Secure") }
                if c.httpOnly { parts.append("HttpOnly") }
                if c.sameSite == "no_restriction" { parts.append("SameSite=None") }
                else if c.sameSite == "lax" { parts.append("SameSite=Lax") }
                else if c.sameSite == "strict" { parts.append("SameSite=Strict") }
                return "Set-Cookie: " + parts.joined(separator: "; ")
            }.joined(separator: "\n")
        case .header, .curl:
            return cookies.map { "\($0.name)=\($0.value)" }.joined(separator: "; ")
        }
    }

    private static func normalizeSameSite(_ raw: String) -> String {
        switch raw.lowercased() {
        case "none", "no_restriction", "norestriction": return "no_restriction"
        case "lax": return "lax"
        case "strict": return "strict"
        default: return "unspecified"
        }
    }

    private static func parseExp(_ any: Any?) -> Double? {
        guard let any else { return nil }
        if let n = any as? NSNumber {
            let d = n.doubleValue
            if d <= 0 { return nil }
            return d > 1e12 ? d / 1000.0 : d
        }
        let s = String(describing: any).trimmingCharacters(in: .whitespacesAndNewlines)
        if s.isEmpty || s == "0" || s.lowercased() == "session" { return nil }
        if let d = Double(s) {
            return d > 1e12 ? d / 1000.0 : (d > 0 ? d : nil)
        }
        let iso = ISO8601DateFormatter()
        if let dt = iso.date(from: s) { return dt.timeIntervalSince1970 }
        let df = DateFormatter()
        df.locale = Locale(identifier: "en_US_POSIX")
        for fmt in ["EEE, dd MMM yyyy HH:mm:ss zzz", "EEE, dd-MMM-yyyy HH:mm:ss zzz", "yyyy-MM-dd HH:mm:ss"] {
            df.dateFormat = fmt
            if let dt = df.date(from: s) { return dt.timeIntervalSince1970 }
        }
        return nil
    }

    private static func stringVal(_ any: Any?) -> String {
        guard let any else { return "" }
        if let s = any as? String { return s }
        if let n = any as? NSNumber { return n.stringValue }
        return String(describing: any)
    }

    private static func boolVal(_ any: Any?, defaultValue: Bool) -> Bool {
        if let b = any as? Bool { return b }
        if let n = any as? NSNumber { return n.boolValue }
        if let s = any as? String {
            let l = s.lowercased()
            if l == "true" || l == "1" { return true }
            if l == "false" || l == "0" { return false }
        }
        return defaultValue
    }
}

@MainActor
final class ProfileStore: ObservableObject {
    @Published var profiles: [SavedCookieProfile] = []
    private let key = "cep_saved_profiles_v1"

    init() {
        if let data = UserDefaults.standard.data(forKey: key),
           let decoded = try? JSONDecoder().decode([SavedCookieProfile].self, from: data) {
            profiles = decoded
        }
    }

    func saveProfile(name: String, domain: String, cookies: [CookieEntry]) {
        let cleanName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let profile = SavedCookieProfile(
            name: cleanName.isEmpty ? (domain.isEmpty ? "Cookie Profile" : domain) : cleanName,
            domain: domain.isEmpty ? "example.com" : domain,
            cookies: cookies
        )
        profiles.insert(profile, at: 0)
        persist()
    }

    func delete(_ profile: SavedCookieProfile) {
        profiles.removeAll { $0.id == profile.id }
        persist()
    }

    private func persist() {
        if let data = try? JSONEncoder().encode(profiles) {
            UserDefaults.standard.set(data, forKey: key)
        }
    }
}
