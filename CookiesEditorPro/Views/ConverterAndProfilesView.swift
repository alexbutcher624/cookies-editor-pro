import SwiftUI
import UniformTypeIdentifiers
import UIKit

struct ConverterView: View {
    @EnvironmentObject private var store: ProfileStore
    @State private var inputText = ""
    @State private var inputFormat: CookieFormat = .auto
    @State private var outputFormat: CookieFormat = .json
    @State private var defaultDomain = "example.com"
    @State private var profileName = ""
    @State private var showImporter = false
    @State private var toast: String? = nil

    private var parsedResult: (detected: CookieFormat, cookies: [CookieEntry]) {
        CookieCodec.parse(text: inputText, format: inputFormat, defaultDomain: defaultDomain)
    }

    private var outputText: String {
        CookieCodec.export(parsedResult.cookies, format: outputFormat)
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    VStack(alignment: .leading, spacing: 10) {
                        HStack {
                            Text("Input Cookies").font(.headline)
                            Spacer()
                            Button {
                                showImporter = true
                            } label: {
                                Label("Load File", systemImage: "doc.badge.plus").font(.subheadline.weight(.semibold))
                            }
                            Button {
                                if let s = UIPasteboard.general.string {
                                    inputText = s
                                    showToast("Pasted from clipboard")
                                }
                            } label: {
                                Label("Paste", systemImage: "doc.on.clipboard").font(.subheadline.weight(.semibold))
                            }
                        }

                        HStack(spacing: 10) {
                            TextField("Default Domain (e.g. example.com)", text: $defaultDomain)
                                .textInputAutocapitalization(.never)
                                .autocorrectionDisabled()
                                .padding(10)
                                .background(Color(.secondarySystemBackground))
                                .clipShape(RoundedRectangle(cornerRadius: 10))
                            Picker("Format", selection: $inputFormat) {
                                ForEach(CookieFormat.allCases) { f in Text(f.label).tag(f) }
                            }
                            .pickerStyle(.menu)
                        }

                        TextEditor(text: $inputText)
                            .font(.system(size: 12, design: .monospaced))
                            .frame(minHeight: 135)
                            .padding(6)
                            .background(Color(.secondarySystemBackground))
                            .clipShape(RoundedRectangle(cornerRadius: 12))

                        HStack {
                            Label(
                                parsedResult.cookies.isEmpty ? "0 cookies detected" : "\(parsedResult.cookies.count) cookie(s) · \(parsedResult.detected.label)",
                                systemImage: parsedResult.cookies.isEmpty ? "info.circle" : "checkmark.circle.fill"
                            )
                            .font(.caption.weight(.semibold))
                            .foregroundColor(parsedResult.cookies.isEmpty ? .secondary : .green)
                            Spacer()
                            if !inputText.isEmpty {
                                Button("Clear") { inputText = "" }.font(.caption.weight(.semibold)).foregroundColor(.red)
                            }
                        }
                    }
                    .padding(14)
                    .background(Color(.systemBackground))
                    .clipShape(RoundedRectangle(cornerRadius: 16))
                    .shadow(color: .black.opacity(0.06), radius: 8, y: 2)

                    if !parsedResult.cookies.isEmpty {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("Convert & Export").font(.headline)
                            ScrollView(.horizontal, showsIndicators: false) {
                                HStack(spacing: 8) {
                                    ForEach(CookieFormat.exportFormats) { fmt in
                                        Button {
                                            outputFormat = fmt
                                        } label: {
                                            Text(fmt.label)
                                                .font(.caption.weight(.bold))
                                                .padding(.horizontal, 12)
                                                .padding(.vertical, 7)
                                                .background(outputFormat == fmt ? Color.accentColor : Color(.secondarySystemBackground))
                                                .foregroundColor(outputFormat == fmt ? .black : .primary)
                                                .clipShape(Capsule())
                                        }
                                        .buttonStyle(.plain)
                                    }
                                }
                            }

                            Text(outputText)
                                .font(.system(size: 11.5, design: .monospaced))
                                .textSelection(.enabled)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .padding(10)
                                .background(Color(.secondarySystemBackground))
                                .clipShape(RoundedRectangle(cornerRadius: 10))

                            HStack(spacing: 10) {
                                Button {
                                    UIPasteboard.general.string = outputText
                                    showToast("Copied as \(outputFormat.label)")
                                } label: {
                                    Label("Copy", systemImage: "doc.on.doc")
                                        .font(.subheadline.weight(.bold))
                                        .frame(maxWidth: .infinity)
                                        .padding(.vertical, 10)
                                        .background(Color.accentColor)
                                        .foregroundColor(.black)
                                        .clipShape(RoundedRectangle(cornerRadius: 11))
                                }
                                ShareLink(item: outputText) {
                                    Label("Share", systemImage: "square.and.arrow.up")
                                        .font(.subheadline.weight(.bold))
                                        .frame(maxWidth: .infinity)
                                        .padding(.vertical, 10)
                                        .background(Color(.secondarySystemBackground))
                                        .foregroundColor(.primary)
                                        .clipShape(RoundedRectangle(cornerRadius: 11))
                                }
                            }

                            HStack(spacing: 8) {
                                TextField("Save as profile name…", text: $profileName)
                                    .padding(9)
                                    .background(Color(.secondarySystemBackground))
                                    .clipShape(RoundedRectangle(cornerRadius: 10))
                                Button("Save") {
                                    store.saveProfile(name: profileName, domain: defaultDomain, cookies: parsedResult.cookies)
                                    profileName = ""
                                    showToast("Saved to Profiles")
                                }
                                .font(.subheadline.weight(.bold))
                                .padding(.horizontal, 14)
                                .padding(.vertical, 9)
                                .background(Color(.secondarySystemBackground))
                                .clipShape(RoundedRectangle(cornerRadius: 10))
                            }
                        }
                        .padding(14)
                        .background(Color(.systemBackground))
                        .clipShape(RoundedRectangle(cornerRadius: 16))
                        .shadow(color: .black.opacity(0.06), radius: 8, y: 2)
                    }
                }
                .padding(16)
            }
            .background(Color(.systemGroupedBackground))
            .navigationTitle("Converter")
            .overlay(alignment: .bottom) {
                if let msg = toast {
                    Text(msg)
                        .font(.subheadline.weight(.semibold))
                        .foregroundColor(.white)
                        .padding(.horizontal, 16)
                        .padding(.vertical, 9)
                        .background(Color.black.opacity(0.86), in: Capsule())
                        .padding(.bottom, 16)
                }
            }
            .fileImporter(isPresented: $showImporter, allowedContentTypes: [.json, .plainText]) { res in
                guard case .success(let url) = res else { return }
                let ok = url.startAccessingSecurityScopedResource()
                defer { if ok { url.stopAccessingSecurityScopedResource() } }
                if let txt = (try? String(contentsOf: url, encoding: .utf8)) ?? (try? String(contentsOf: url, encoding: .isoLatin1)) {
                    inputText = txt
                    showToast("Loaded \(url.lastPathComponent)")
                }
            }
        }
    }

    private func showToast(_ msg: String) {
        toast = msg
        Task {
            try? await Task.sleep(nanoseconds: 2_000_000_000)
            if toast == msg { toast = nil }
        }
    }
}

struct ProfilesView: View {
    @EnvironmentObject private var store: ProfileStore
    @State private var selectedProfile: SavedCookieProfile? = nil

    var body: some View {
        NavigationStack {
            Group {
                if store.profiles.isEmpty {
                    VStack(spacing: 12) {
                        Image(systemName: "tray.full")
                            .font(.system(size: 40))
                            .foregroundColor(.secondary)
                        Text("No Saved Profiles")
                            .font(.title3.weight(.bold))
                        Text("Use the Converter tab to parse and save cookie backups locally on your device.")
                            .font(.subheadline)
                            .foregroundColor(.secondary)
                            .multilineTextAlignment(.center)
                            .padding(.horizontal, 28)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(Color(.systemGroupedBackground))
                } else {
                    List {
                        ForEach(store.profiles) { prof in
                            Button { selectedProfile = prof } label: {
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(prof.name).font(.headline).foregroundColor(.primary)
                                    Text("\(prof.domain) · \(prof.cookies.count) cookie(s)")
                                        .font(.caption).foregroundColor(.secondary)
                                }
                                .padding(.vertical, 3)
                            }
                            .swipeActions {
                                Button(role: .destructive) { store.delete(prof) } label: {
                                    Label("Delete", systemImage: "trash")
                                }
                            }
                        }
                    }
                }
            }
            .navigationTitle("Profiles")
            .sheet(item: $selectedProfile) { prof in
                ProfileDetailSheet(profile: prof)
            }
        }
    }
}

struct ProfileDetailSheet: View {
    @Environment(\.dismiss) private var dismiss
    let profile: SavedCookieProfile
    @State private var format: CookieFormat = .json
    @State private var copied = false

    private var exported: String {
        CookieCodec.export(profile.cookies, format: format)
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 12) {
                Picker("Export Format", selection: $format) {
                    ForEach(CookieFormat.exportFormats) { f in Text(f.label).tag(f) }
                }
                .pickerStyle(.segmented)
                .padding(.horizontal)

                ScrollView {
                    Text(exported)
                        .font(.system(size: 11.5, design: .monospaced))
                        .textSelection(.enabled)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(12)
                        .background(Color(.secondarySystemBackground))
                        .clipShape(RoundedRectangle(cornerRadius: 12))
                        .padding(.horizontal)
                }

                HStack(spacing: 12) {
                    Button {
                        UIPasteboard.general.string = exported
                        copied = true
                    } label: {
                        Label(copied ? "Copied!" : "Copy to Safari", systemImage: copied ? "checkmark" : "doc.on.doc")
                            .font(.headline)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 12)
                            .background(Color.accentColor)
                            .foregroundColor(.black)
                            .clipShape(RoundedRectangle(cornerRadius: 12))
                    }
                    ShareLink(item: exported) {
                        Label("Share", systemImage: "square.and.arrow.up")
                            .font(.headline)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 12)
                            .background(Color(.secondarySystemBackground))
                            .foregroundColor(.primary)
                            .clipShape(RoundedRectangle(cornerRadius: 12))
                    }
                }
                .padding(.horizontal)
                .padding(.bottom, 12)
            }
            .padding(.top, 12)
            .navigationTitle(profile.name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
    }
}
