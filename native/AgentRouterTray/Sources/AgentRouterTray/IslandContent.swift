import AppKit

// Which optional sections the expanded Dynamic Island shows. The toggles
// live in a submenu next to the tray menu's "Dynamic Island" item; the
// upstream menu builder stays untouched and the submenu is added after it.

enum IslandContentSettings {
    static let showSummaryKey = "DynamicIslandShowSummary"
    static let showSummaryDefault = true

    static let showLimitsKey = "DynamicIslandShowLimits"
    static let showLimitsDefault = true

    static func showSummary(_ defaults: UserDefaults = .standard) -> Bool {
        defaults.object(forKey: showSummaryKey) as? Bool ?? showSummaryDefault
    }

    static func showLimits(_ defaults: UserDefaults = .standard) -> Bool {
        defaults.object(forKey: showLimitsKey) as? Bool ?? showLimitsDefault
    }
}

@MainActor final class IslandContentMenu: NSObject {
    static let shared = IslandContentMenu()

    static var submenuTitle: String { t("Island Content", "岛内显示", "島內顯示", "アイランドの表示内容", "아일랜드 표시 항목") }
    static var summaryTitle: String { t("Usage Summary", "用量汇总", "用量匯總", "使用量サマリー", "사용량 요약") }
    static var limitsTitle: String { t("Usage Limits", "用量限额", "用量限額", "使用量の上限", "사용량 한도") }

    /// Adds the island content submenu right after the "Dynamic Island"
    /// item, only while the island is on.
    static func insert(into menu: NSMenu, islandEnabled: Bool, defaults: UserDefaults = .standard) {
        guard islandEnabled,
              let index = menu.items.firstIndex(where: { $0.title == Strings.menuDynamicIsland }) else { return }
        let submenu = NSMenu()
        submenu.autoenablesItems = false
        let summary = NSMenuItem(title: summaryTitle, action: #selector(toggleSummary), keyEquivalent: "")
        summary.target = shared
        summary.state = IslandContentSettings.showSummary(defaults) ? .on : .off
        submenu.addItem(summary)
        let limits = NSMenuItem(title: limitsTitle, action: #selector(toggleLimits), keyEquivalent: "")
        limits.target = shared
        limits.state = IslandContentSettings.showLimits(defaults) ? .on : .off
        submenu.addItem(limits)
        let item = NSMenuItem(title: submenuTitle, action: nil, keyEquivalent: "")
        item.submenu = submenu
        menu.insertItem(item, at: index + 1)
    }

    @objc private func toggleSummary() {
        UserDefaults.standard.set(!IslandContentSettings.showSummary(), forKey: IslandContentSettings.showSummaryKey)
    }

    @objc private func toggleLimits() {
        UserDefaults.standard.set(!IslandContentSettings.showLimits(), forKey: IslandContentSettings.showLimitsKey)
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
