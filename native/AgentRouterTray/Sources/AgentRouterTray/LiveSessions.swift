import AppKit
import SwiftUI

// Live agent sessions shown in the Dynamic Island. The host process scans
// Claude Code / Codex session state and pushes display rows; a row's key is
// opaque and only meaningful to the host, which resolves it to a deep link
// or terminal window when the row is clicked.

enum LiveSessionState: String, CaseIterable {
    case waiting, done, running
}

struct LiveSessionRow: Equatable, Identifiable {
    let key: String
    let agent: String
    let app: String
    let state: LiveSessionState
    let title: String
    let project: String
    let since: Date
    let waitingFor: String?
    let profileId: String?

    var id: String { key }

    init?(_ object: [String: Any]) {
        guard let key = object["key"] as? String, !key.isEmpty,
              let raw = object["state"] as? String, let state = LiveSessionState(rawValue: raw) else { return nil }
        self.key = key
        self.agent = object["agent"] as? String ?? ""
        self.app = object["app"] as? String ?? ""
        self.state = state
        self.title = object["title"] as? String ?? ""
        self.project = object["project"] as? String ?? ""
        let since = (object["since"] as? NSNumber)?.doubleValue ?? 0
        self.since = Date(timeIntervalSince1970: since / 1000)
        self.waitingFor = object["waitingFor"] as? String
        self.profileId = object["profileId"] as? String
    }
}

@MainActor final class LiveSessionStore: ObservableObject {
    static let shared = LiveSessionStore()
    @Published private(set) var rows: [LiveSessionRow] = []
    @Published private(set) var idle = 0
    @Published private(set) var more = 0

    func apply(_ object: [String: Any]) {
        let rows = (object["sessions"] as? [[String: Any]] ?? []).compactMap(LiveSessionRow.init)
        let idle = (object["idle"] as? NSNumber)?.intValue ?? 0
        let more = (object["more"] as? NSNumber)?.intValue ?? 0
        if rows != self.rows { self.rows = rows }
        if idle != self.idle { self.idle = idle }
        if more != self.more { self.more = more }
    }

    func clear() { apply([:]) }

    func count(_ state: LiveSessionState) -> Int { rows.filter { $0.state == state }.count }

    func open(_ row: LiveSessionRow) {
        emit("openSession", row.key)
        NotificationCenter.default.post(name: .liveSessionOpened, object: nil)
    }
}

extension Notification.Name {
    static let liveSessionOpened = Notification.Name("AgentRouterLiveSessionOpened")
}

enum LiveSessionPresentation {
    static let rowHeight: CGFloat = 38
    static let groupHeaderHeight: CGFloat = 18
    static let footerHeight: CGFloat = 18

    static func color(_ state: LiveSessionState) -> Color {
        switch state {
        case .waiting: return Color(red: 0.94, green: 0.62, blue: 0.15)
        case .done: return Color(red: 0.52, green: 0.72, blue: 0.92)
        case .running: return Color(red: 0.36, green: 0.79, blue: 0.65)
        }
    }

    static func groupTitle(_ state: LiveSessionState) -> String {
        switch state {
        case .waiting: return t("Needs you", "等你处理", "等你處理", "対応待ち", "응답 대기")
        case .done: return t("Just finished", "刚完成", "剛完成", "完了したばかり", "방금 완료")
        case .running: return t("Running", "运行中", "執行中", "実行中", "실행 중")
        }
    }

    static func waitingText(_ raw: String?) -> String {
        let value = raw?.lowercased() ?? ""
        if value == "input needed" { return t("Needs your answer", "需要你回答", "需要你回答", "回答が必要", "답변 필요") }
        if value == "dialog open" { return t("Waiting for your choice", "等你确认", "等你確認", "確認待ち", "확인 대기") }
        if value.contains("approv") || value.contains("permission") || value.contains("plan") {
            return t("Needs approval", "等你批准", "等你批准", "承認待ち", "승인 대기")
        }
        return t("Needs you", "等你处理", "等你處理", "対応待ち", "응답 대기")
    }

    static func appName(agent: String, app: String) -> String {
        switch (agent, app) {
        case (_, "claude-desktop"): return "Claude"
        case (_, "codex-desktop"): return "Codex"
        case ("codex", _): return "Codex CLI"
        default: return "Claude Code"
        }
    }

    static func subtitle(_ row: LiveSessionRow) -> String {
        var parts: [String] = []
        if row.state == .waiting { parts.append(waitingText(row.waitingFor)) }
        parts.append(appName(agent: row.agent, app: row.app))
        if !row.project.isEmpty, row.project != row.title { parts.append(row.project) }
        if let profile = row.profileId, !profile.isEmpty { parts.append(profile) }
        return parts.joined(separator: " · ")
    }

    static func elapsed(since: Date, now: Date) -> String {
        let minutes = Int(max(0, now.timeIntervalSince(since)) / 60)
        if minutes < 1 { return t("now", "刚刚", "剛剛", "たった今", "방금") }
        if minutes < 60 { return t("\(minutes) min", "\(minutes) 分钟", "\(minutes) 分鐘", "\(minutes) 分", "\(minutes)분") }
        let hours = minutes / 60
        return t("\(hours) h", "\(hours) 小时", "\(hours) 小時", "\(hours) 時間", "\(hours)시간")
    }

    static func footer(more: Int, idle: Int) -> String? {
        var parts: [String] = []
        if more > 0 { parts.append(t("\(more) more", "另有 \(more) 个", "另有 \(more) 個", "ほか \(more) 件", "외 \(more)개")) }
        if idle > 0 { parts.append(t("\(idle) idle", "\(idle) 个空闲", "\(idle) 個閒置", "待機中 \(idle) 件", "대기 \(idle)개")) }
        return parts.isEmpty ? nil : parts.joined(separator: " · ")
    }

    /// Height the expanded session list takes, so the usage-limits scroll
    /// area can give up the same space and the island stays inside its panel.
    static func estimatedHeight(rows: [LiveSessionRow], footer: Bool) -> CGFloat {
        guard !rows.isEmpty else { return 0 }
        let groups = Set(rows.map(\.state)).count
        return CGFloat(groups) * groupHeaderHeight + CGFloat(rows.count) * rowHeight + (footer ? footerHeight : 0) + 10
    }

    static func groups(_ rows: [LiveSessionRow]) -> [(LiveSessionState, [LiveSessionRow])] {
        LiveSessionState.allCases.compactMap { state in
            let matching = rows.filter { $0.state == state }
            return matching.isEmpty ? nil : (state, matching)
        }
    }

    private static func t(_ en: String, _ zhCN: String, _ zhTW: String, _ ja: String, _ ko: String) -> String {
        switch NativeLocalization.currentResolvedLocale {
        case NativeLocalization.chineseLocale: return zhCN
        case NativeLocalization.traditionalChineseLocale: return zhTW
        case NativeLocalization.japaneseLocale: return ja
        case NativeLocalization.koreanLocale: return ko
        default: return en
        }
    }
}

/// Collapsed-wing counts: one dot and number per non-empty state.
struct LiveSessionWingBadge: View {
    @ObservedObject var store: LiveSessionStore

    var body: some View {
        let counts = LiveSessionState.allCases.map { ($0, store.count($0)) }.filter { $0.1 > 0 }
        if !counts.isEmpty {
            HStack(spacing: 6) {
                ForEach(counts, id: \.0) { state, count in
                    HStack(spacing: 3) {
                        Circle()
                            .fill(LiveSessionPresentation.color(state))
                            .frame(width: 6, height: 6)
                        Text("\(count)")
                            .font(.system(size: 11, weight: .bold, design: .rounded))
                            .foregroundStyle(Color.white.opacity(0.95))
                            .monospacedDigit()
                    }
                    .accessibilityElement(children: .combine)
                    .accessibilityLabel("\(LiveSessionPresentation.groupTitle(state)) \(count)")
                }
            }
        }
    }
}

/// Expanded list: sessions that need attention, grouped by state.
struct LiveSessionsSection: View {
    @ObservedObject var store: LiveSessionStore

    var body: some View {
        if !store.rows.isEmpty {
            TimelineView(.periodic(from: .now, by: 30)) { context in
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(LiveSessionPresentation.groups(store.rows), id: \.0) { state, rows in
                        Text(LiveSessionPresentation.groupTitle(state))
                            .font(.system(size: 10.5, weight: .semibold, design: .rounded))
                            .foregroundStyle(Color.white.opacity(0.45))
                            .frame(height: LiveSessionPresentation.groupHeaderHeight, alignment: .bottomLeading)
                            .padding(.leading, 8)
                        ForEach(rows) { row in
                            LiveSessionRowView(row: row, now: context.date) { store.open(row) }
                        }
                    }
                    if let footer = LiveSessionPresentation.footer(more: store.more, idle: store.idle) {
                        Text(footer)
                            .font(.system(size: 10.5, design: .rounded))
                            .foregroundStyle(Color.white.opacity(0.4))
                            .frame(height: LiveSessionPresentation.footerHeight, alignment: .leading)
                            .padding(.leading, 8)
                    }
                }
                .padding(.bottom, 10)
            }
        }
    }
}

private struct LiveSessionRowView: View {
    let row: LiveSessionRow
    let now: Date
    let action: () -> Void
    @State private var hovering = false

    var body: some View {
        Button(action: action) {
            HStack(spacing: 9) {
                Circle()
                    .fill(LiveSessionPresentation.color(row.state))
                    .frame(width: 7, height: 7)
                VStack(alignment: .leading, spacing: 1) {
                    Text(row.title.isEmpty ? LiveSessionPresentation.appName(agent: row.agent, app: row.app) : row.title)
                        .font(.system(size: 12.5, weight: .medium, design: .rounded))
                        .foregroundStyle(Color.white.opacity(0.95))
                        .lineLimit(1)
                        .truncationMode(.tail)
                    Text(LiveSessionPresentation.subtitle(row))
                        .font(.system(size: 10.5, design: .rounded))
                        .foregroundStyle(Color.white.opacity(0.5))
                        .lineLimit(1)
                        .truncationMode(.tail)
                }
                Spacer(minLength: 8)
                Text(LiveSessionPresentation.elapsed(since: row.since, now: now))
                    .font(.system(size: 10.5, design: .rounded))
                    .monospacedDigit()
                    .foregroundStyle(Color.white.opacity(0.5))
                Image(systemName: "arrow.up.forward")
                    .font(.system(size: 9, weight: .semibold))
                    .foregroundStyle(Color.white.opacity(hovering ? 0.8 : 0.35))
            }
            .padding(.horizontal, 8)
            .frame(height: LiveSessionPresentation.rowHeight)
            .background(
                RoundedRectangle(cornerRadius: 9, style: .continuous)
                    .fill(Color.white.opacity(hovering ? 0.08 : 0))
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .pointingHandCursor()
        .onHover { value in
            withAnimation(.easeOut(duration: 0.12)) { hovering = value }
        }
        .accessibilityLabel("\(row.title), \(LiveSessionPresentation.subtitle(row))")
    }
}
