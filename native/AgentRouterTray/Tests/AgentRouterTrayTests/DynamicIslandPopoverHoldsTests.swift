import AppKit
import XCTest
@testable import AgentRouterTray

final class DynamicIslandPopoverHoldsTests: XCTestCase {
    func testEachPopoverTakesAndReleasesOneHold() {
        let first = NSPopover(), second = NSPopover()
        var holds = DynamicIslandPopoverHolds()
        XCTAssertTrue(holds.begin(ObjectIdentifier(first)))
        XCTAssertFalse(holds.begin(ObjectIdentifier(first)), "a repeated show must not stack holds")
        XCTAssertTrue(holds.begin(ObjectIdentifier(second)))
        XCTAssertTrue(holds.end(ObjectIdentifier(first)))
        XCTAssertFalse(holds.end(ObjectIdentifier(first)), "a repeated close must not release twice")
        XCTAssertFalse(holds.isEmpty)
        XCTAssertTrue(holds.end(ObjectIdentifier(second)))
        XCTAssertTrue(holds.isEmpty)
    }

    func testPopoverThatNeverHeldReleasesNothing() {
        var holds = DynamicIslandPopoverHolds()
        XCTAssertFalse(holds.end(ObjectIdentifier(NSPopover())))
    }
}
