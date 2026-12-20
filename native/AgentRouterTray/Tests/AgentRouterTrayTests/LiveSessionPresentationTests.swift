import XCTest
@testable import AgentRouterTray

final class LiveSessionPresentationTests: XCTestCase {
    private func row(_ state: String, key: String = "k", extra: [String: Any] = [:]) -> LiveSessionRow? {
        var object: [String: Any] = ["key": key, "agent": "claude-code", "app": "claude-desktop", "state": state, "title": "Fix login", "project": "web", "since": 1_000_000]
        object.merge(extra) { _, new in new }
        return LiveSessionRow(object)
    }

    func testRowsRequireKeyAndKnownState() {
        XCTAssertNotNil(row("running"))
        XCTAssertNil(row("sleeping"))
        XCTAssertNil(LiveSessionRow(["state": "running"]))
        XCTAssertEqual(row("done")?.since, Date(timeIntervalSince1970: 1000))
    }

    func testGroupsFollowUrgencyOrder() {
        let rows = [row("running", key: "a"), row("waiting", key: "b"), row("done", key: "c"), row("running", key: "d")].compactMap { $0 }
        let groups = LiveSessionPresentation.groups(rows)
        XCTAssertEqual(groups.map(\.0), [.waiting, .done, .running])
        XCTAssertEqual(groups.last?.1.map(\.key), ["a", "d"])
    }

    func testEstimatedHeightCountsGroupsRowsAndFooter() {
        XCTAssertEqual(LiveSessionPresentation.estimatedHeight(rows: [], footer: true), 0)
        let rows = [row("running", key: "a"), row("running", key: "b"), row("waiting", key: "c")].compactMap { $0 }
        let expected = 2 * LiveSessionPresentation.groupHeaderHeight + 3 * LiveSessionPresentation.rowHeight + LiveSessionPresentation.footerHeight + 10
        XCTAssertEqual(LiveSessionPresentation.estimatedHeight(rows: rows, footer: true), expected)
    }

    func testLimitsAreaGivesUpSpaceForSessions() {
        let full = DynamicIslandLayoutPolicy.limitsHeight(panelHeight: 700)
        XCTAssertEqual(DynamicIslandLayoutPolicy.limitsHeight(panelHeight: 700, extraContentHeight: 100), full - 100)
        XCTAssertEqual(DynamicIslandLayoutPolicy.limitsHeight(panelHeight: 700, extraContentHeight: 10_000), DynamicIslandLayoutPolicy.minimumLimitsHeight)
    }

    func testAppNamesAndFooter() {
        XCTAssertEqual(LiveSessionPresentation.appName(agent: "claude-code", app: "claude-desktop"), "Claude")
        XCTAssertEqual(LiveSessionPresentation.appName(agent: "codex", app: "codex-desktop"), "Codex")
        XCTAssertEqual(LiveSessionPresentation.appName(agent: "codex", app: "terminal"), "Codex CLI")
        XCTAssertEqual(LiveSessionPresentation.appName(agent: "claude-code", app: "terminal"), "Claude Code")
        XCTAssertNil(LiveSessionPresentation.footer(more: 0, idle: 0))
        XCTAssertNotNil(LiveSessionPresentation.footer(more: 0, idle: 3))
    }

    func testElapsedBuckets() {
        let now = Date(timeIntervalSince1970: 10_000)
        let recent = LiveSessionPresentation.elapsed(since: now.addingTimeInterval(-20), now: now)
        let minutes = LiveSessionPresentation.elapsed(since: now.addingTimeInterval(-5 * 60), now: now)
        let hours = LiveSessionPresentation.elapsed(since: now.addingTimeInterval(-2 * 3600), now: now)
        XCTAssertFalse(recent.contains("5"))
        XCTAssertTrue(minutes.contains("5"))
        XCTAssertTrue(hours.contains("2"))
        XCTAssertNotEqual(minutes, hours)
    }
}
