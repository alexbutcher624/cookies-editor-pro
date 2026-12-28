import SwiftUI
import UIKit

struct ContentView: View {
    var body: some View {
        TabView {
            SetupGuideView()
                .tabItem { Label("Setup", systemImage: "safari.fill") }

            ConverterView()
                .tabItem { Label("Converter", systemImage: "arrow.left.arrow.right") }

            ProfilesView()
                .tabItem { Label("Profiles", systemImage: "tray.full.fill") }

            HelpView()
                .tabItem { Label("Help", systemImage: "questionmark.circle.fill") }
        }
    }
}

struct SetupGuideView: View {
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    // Hero Banner
                    HStack(spacing: 14) {
                        Image(systemName: "shield.lefthalf.filled.badge.checkmark")
                            .font(.system(size: 32, weight: .bold))
                            .foregroundColor(.black)
                            .frame(width: 60, height: 60)
                            .background(Color.accentColor, in: RoundedRectangle(cornerRadius: 16, style: .continuous))

                        VStack(alignment: .leading, spacing: 3) {
                            Text("Cookies Editor Pro")
                                .font(.title2.weight(.heavy))
                            Text("Safari Web Extension · v1.0.0")
                                .font(.subheadline.weight(.medium))
                                .foregroundColor(.secondary)
                        }
                        Spacer()
                    }
                    .padding(16)
                    .background(Color(.systemBackground))
                    .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
                    .shadow(color: .black.opacity(0.06), radius: 8, y: 2)

                    // Step-by-step Safari Activation
                    VStack(alignment: .leading, spacing: 12) {
                        Text("Enable or Disable in Safari")
                            .font(.headline)

                        stepRow(num: "1", title: "Open iOS Settings", detail: "iOS 18+: Settings → Apps → Safari → Extensions\niOS 16–17: Settings → Safari → Extensions")
                        stepRow(num: "2", title: "Toggle Cookies Editor Pro", detail: "Switch the extension On (or Off anytime) right inside Safari's extension list.")
                        stepRow(num: "3", title: "Allow All Websites", detail: "Under Permissions, set \"Other Websites\" to Allow so HttpOnly, Secure, and subdomain cookies inject reliably everywhere.")
                        stepRow(num: "4", title: "Open Safari & Tap the Puzzle Icon", detail: "Tap the page menu / puzzle icon in Safari's address bar → Cookies Editor Pro to inspect, edit, inject, import, or export.")

                        HStack(spacing: 10) {
                            Button {
                                if let url = URL(string: UIApplication.openSettingsURLString) {
                                    UIApplication.shared.open(url)
                                }
                            } label: {
                                Label("Open Settings", systemImage: "gear")
                                    .font(.subheadline.weight(.bold))
                                    .frame(maxWidth: .infinity)
                                    .padding(.vertical, 12)
                                    .background(Color.accentColor)
                                    .foregroundColor(.black)
                                    .clipShape(RoundedRectangle(cornerRadius: 12))
                            }

                            Button {
                                if let url = URL(string: "https://httpbin.org/cookies") {
                                    UIApplication.shared.open(url)
                                }
                            } label: {
                                Label("Test in Safari", systemImage: "safari")
                                    .font(.subheadline.weight(.bold))
                                    .frame(maxWidth: .infinity)
                                    .padding(.vertical, 12)
                                    .background(Color(.secondarySystemBackground))
                                    .foregroundColor(.primary)
                                    .clipShape(RoundedRectangle(cornerRadius: 12))
                            }
                        }
                        .padding(.top, 4)
                    }
                    .padding(16)
                    .background(Color(.systemBackground))
                    .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
                    .shadow(color: .black.opacity(0.06), radius: 8, y: 2)

                    // Why It's More Reliable
                    VStack(alignment: .leading, spacing: 10) {
                        Text("Built for Reliability")
                            .font(.headline)
                        featureRow(icon: "bolt.shield.fill", title: "Dual-Engine Injection", detail: "Combines Safari's native browser.cookies API (for HttpOnly, Secure & SameSite) with a multi-step normalization retry chain and DOM fallback.")
                        featureRow(icon: "doc.text.magnifyingglass", title: "All Popular Formats", detail: "Import & export JSON (Full/EditThisCookie/Cookie-Editor), JSON Key-Value Map, Netscape cookies.txt, HTTP Cookie headers, Set-Cookie lines, and cURL commands.")
                        featureRow(icon: "lock.fill", title: "100% On-Device & Private", detail: "All cookies stay inside Safari and local device storage. Zero servers, zero tracking, zero telemetry.")
                        featureRow(icon: "pause.circle.fill", title: "Quick Enable / Pause", detail: "Toggle globally or pause individual websites directly from the Safari popup header anytime.")
                    }
                    .padding(16)
                    .background(Color(.systemBackground))
                    .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
                    .shadow(color: .black.opacity(0.06), radius: 8, y: 2)
                }
                .padding(16)
            }
            .background(Color(.systemGroupedBackground))
            .navigationTitle("Cookies Editor Pro")
        }
    }

    private func stepRow(num: String, title: String, detail: String) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Text(num)
                .font(.caption.weight(.heavy))
                .foregroundColor(.black)
                .frame(width: 24, height: 24)
                .background(Color.accentColor, in: Circle())
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.subheadline.weight(.bold))
                Text(detail).font(.caption).foregroundColor(.secondary)
            }
        }
    }

    private func featureRow(icon: String, title: String, detail: String) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: icon)
                .font(.system(size: 16, weight: .semibold))
                .foregroundColor(.accentColor)
                .frame(width: 24, height: 24)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.subheadline.weight(.bold))
                Text(detail).font(.caption).foregroundColor(.secondary)
            }
        }
    }
}

struct HelpView: View {
    var body: some View {
        NavigationStack {
            List {
                Section("Supported Import / Export Formats") {
                    LabeledContent("JSON (Full)", value: "Cookie-Editor, EditThisCookie, DevTools")
                    LabeledContent("JSON Map", value: "{\"name\": \"value\"}")
                    LabeledContent("Netscape", value: "cookies.txt (incl. #HttpOnly_)")
                    LabeledContent("Header", value: "name1=val1; name2=val2")
                    LabeledContent("Set-Cookie", value: "Full attribute lines")
                    LabeledContent("cURL", value: "Import -b / -H Cookie:")
                }
                Section("Why Cookies Sometimes Fail on Other Apps") {
                    Text("• __Host- cookies must be Secure, Path=/, and host-only (no Domain attribute). Cookies Editor Pro fixes this automatically.")
                        .font(.footnote)
                    Text("• SameSite=None requires Secure=true on Safari. Normalized automatically.")
                        .font(.footnote)
                    Text("• Millisecond expiration timestamps are converted to Unix seconds automatically.")
                        .font(.footnote)
                    Text("• If Safari rejects a domain mismatch, enable \"Force cookies onto current tab host\" in the Import sheet.")
                        .font(.footnote)
                }
                Section("Sideloading Note") {
                    Text("Because this app includes a Safari Web Extension (.appex), sign BOTH the main app and PlugIns/CookiesEditorProExtension.appex together using a valid certificate/provisioning profile (e.g., Xcode, AltStore, SideStore, or ESign with App Extension support). LiveContainer cannot register Safari extensions.")
                        .font(.footnote)
                        .foregroundColor(.secondary)
                }
                Section("Privacy") {
                    Text("Cookies Editor Pro runs 100% locally on your device. It does not collect, log, or transmit your cookies anywhere.")
                        .font(.footnote)
                        .foregroundColor(.secondary)
                }
            }
            .navigationTitle("Help & Formats")
        }
    }
}
