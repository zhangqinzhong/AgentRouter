import AppKit
import XCTest
@testable import AgentRouterTray

@MainActor
final class IslandContentMenuTests: XCTestCase {
    private var defaults: UserDefaults!
    private let suite = "IslandContentMenuTests"

    override func setUp() {
        super.setUp()
        defaults = UserDefaults(suiteName: suite)
        defaults.removePersistentDomain(forName: suite)
    }

    override func tearDown() {
        defaults.removePersistentDomain(forName: suite)
        super.tearDown()
    }

    private func trayMenu() -> NSMenu {
        let menu = NSMenu()
        menu.addItem(NSMenuItem(title: "Today", action: nil, keyEquivalent: ""))
        menu.addItem(NSMenuItem(title: Strings.menuDynamicIsland, action: nil, keyEquivalent: ""))
        menu.addItem(NSMenuItem(title: Strings.menuMenuBarIcon, action: nil, keyEquivalent: ""))
        return menu
    }

    func testSummaryShowsUntilTurnedOff() {
        XCTAssertTrue(IslandContentSettings.showSummary(defaults))
        defaults.set(false, forKey: IslandContentSettings.showSummaryKey)
        XCTAssertFalse(IslandContentSettings.showSummary(defaults))
    }

    func testLimitsShowUntilTurnedOff() {
        XCTAssertTrue(IslandContentSettings.showLimits(defaults))
        defaults.set(false, forKey: IslandContentSettings.showLimitsKey)
        XCTAssertFalse(IslandContentSettings.showLimits(defaults))
    }

    func testSubmenuFollowsTheIslandItemWithCurrentState() {
        defaults.set(false, forKey: IslandContentSettings.showSummaryKey)
        let menu = trayMenu()
        IslandContentMenu.insert(into: menu, islandEnabled: true, defaults: defaults)
        XCTAssertEqual(menu.items.map(\.title), ["Today", Strings.menuDynamicIsland, IslandContentMenu.submenuTitle, Strings.menuMenuBarIcon])
        let items = menu.items[2].submenu?.items ?? []
        XCTAssertEqual(items.map(\.title), [IslandContentMenu.summaryTitle, IslandContentMenu.limitsTitle])
        XCTAssertEqual(items.map(\.state), [.off, .on])
    }

    func testNoSubmenuWhileTheIslandIsOff() {
        let menu = trayMenu()
        IslandContentMenu.insert(into: menu, islandEnabled: false, defaults: defaults)
        XCTAssertEqual(menu.items.count, 3)
    }
}
