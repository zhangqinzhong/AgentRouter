import XCTest
@testable import AgentRouterTray

final class IslandLimitsSettingsTests: XCTestCase {
    private var defaults: UserDefaults!
    private let suite = "IslandLimitsSettingsTests"
    private let prefix = LimitsSettingsStore.islandKeyPrefix

    override func setUp() {
        super.setUp()
        defaults = UserDefaults(suiteName: suite)
        defaults.removePersistentDomain(forName: suite)
    }

    override func tearDown() {
        defaults.removePersistentDomain(forName: suite)
        super.tearDown()
    }

    func testIslandStartsFromTheMenuBarChoicesThenStaysSeparate() {
        let menuBar = LimitsSettingsStore(userDefaults: defaults)
        menuBar.setDisplayModeFromMenu(.remaining)
        menuBar.setProviderVisibilityFromMenu("cursor", isVisible: false)

        let island = LimitsSettingsStore(userDefaults: defaults, keyPrefix: prefix, seed: menuBar)
        XCTAssertEqual(island.displayMode, .remaining)
        XCTAssertFalse(island.isVisible("cursor"))

        island.setProviderVisibilityFromMenu("cursor", isVisible: true)
        island.setProviderVisibilityFromMenu("claude", isVisible: false)
        island.setDisplayModeFromMenu(.used)
        XCTAssertFalse(menuBar.isVisible("cursor"), "island toggles leave the menu bar panel alone")
        XCTAssertTrue(menuBar.isVisible("claude"))
        XCTAssertEqual(menuBar.displayMode, .remaining)

        menuBar.setShowSubscriptionsFromMenu(false)
        XCTAssertTrue(island.showSubscriptions, "menu bar toggles leave the island alone")
    }

    func testIslandChoicesSurviveARestartInsteadOfReseeding() {
        let menuBar = LimitsSettingsStore(userDefaults: defaults)
        let island = LimitsSettingsStore(userDefaults: defaults, keyPrefix: prefix, seed: menuBar)
        island.setProviderVisibilityFromMenu("codex", isVisible: false)

        let reopened = LimitsSettingsStore(userDefaults: defaults, keyPrefix: prefix, seed: LimitsSettingsStore(userDefaults: defaults))
        XCTAssertFalse(reopened.isVisible("codex"))
        XCTAssertTrue(LimitsSettingsStore(userDefaults: defaults).isVisible("codex"))
    }

    func testPercentTextFollowsEachSurfacesMode() {
        let menuBar = LimitsSettingsStore(userDefaults: defaults)
        let island = LimitsSettingsStore(userDefaults: defaults, keyPrefix: prefix, seed: menuBar)
        island.setDisplayModeFromMenu(.remaining)
        XCTAssertEqual(LimitsSettingsStore.formatPercentText(30, defaults: defaults), "30%")
        XCTAssertEqual(LimitsSettingsStore.formatPercentText(30, defaults: defaults, keyPrefix: prefix), "70%")
    }
}
