import XCTest
@testable import AgentRouterTray

@MainActor
final class BackgroundRefreshSuspensionTests: XCTestCase {
    nonisolated private static let active = SystemActivitySnapshot(isOnConsole: true, isScreenLocked: false, areAllDisplaysAsleep: false)
    nonisolated private static let locked = SystemActivitySnapshot(isOnConsole: true, isScreenLocked: true, areAllDisplaysAsleep: false)

    private final class Recorder {
        var snapshot: SystemActivitySnapshot = BackgroundRefreshSuspensionTests.active
        var now = Date(timeIntervalSince1970: 1_000)
        var pauses = 0
        var resumes = 0
        var catchUps: [Date] = []
        var published: [Bool] = []
        var catchUpGate: CheckedContinuation<Void, Never>?
        var holdCatchUp = false
    }

    private func makeCoordinator(_ recorder: Recorder) -> BackgroundRefreshSuspensionCoordinator {
        BackgroundRefreshSuspensionCoordinator(
            snapshot: { recorder.snapshot },
            now: { recorder.now },
            actions: .init(
                pause: { recorder.pauses += 1 },
                resume: { recorder.resumes += 1 },
                catchUp: { now in
                    recorder.catchUps.append(now)
                    if recorder.holdCatchUp {
                        await withCheckedContinuation { recorder.catchUpGate = $0 }
                    }
                },
                publish: { recorder.published.append($0) }
            )
        )
    }

    private func drainCatchUp(_ coordinator: BackgroundRefreshSuspensionCoordinator) async {
        await coordinator.wakeCatchUpTask?.value
    }

    func testLaunchWhileLockedStartsPausedAndTellsTheHost() {
        let recorder = Recorder()
        recorder.snapshot = Self.locked
        let coordinator = makeCoordinator(recorder)
        XCTAssertTrue(coordinator.isPaused)
        XCTAssertEqual(recorder.pauses, 1)
        XCTAssertEqual(recorder.published, [true])
    }

    func testLaunchWhileActiveDoesNotPauseOrPublish() {
        let recorder = Recorder()
        let coordinator = makeCoordinator(recorder)
        XCTAssertFalse(coordinator.isPaused)
        XCTAssertEqual(recorder.pauses, 0)
        XCTAssertEqual(recorder.published, [])
    }

    func testLockPausesAndUnlockResumesWithOneCatchUp() async {
        let recorder = Recorder()
        let coordinator = makeCoordinator(recorder)

        recorder.snapshot = Self.locked
        coordinator.handle(.screenLocked)
        XCTAssertTrue(coordinator.isPaused)
        XCTAssertEqual(recorder.pauses, 1)
        XCTAssertEqual(recorder.published, [true])

        recorder.snapshot = Self.active
        coordinator.handle(.screenUnlocked)
        XCTAssertFalse(coordinator.isPaused)
        XCTAssertEqual(recorder.resumes, 1)
        XCTAssertEqual(recorder.published, [true, false])
        await drainCatchUp(coordinator)
        XCTAssertEqual(recorder.catchUps, [recorder.now])
    }

    func testWakingDisplayOntoLockScreenStaysPausedWithoutCatchUp() async {
        let recorder = Recorder()
        let coordinator = makeCoordinator(recorder)
        coordinator.handle(.screenLocked)
        coordinator.handle(.screensDidSleep)

        recorder.snapshot = Self.locked
        coordinator.handle(.screensDidWake)
        XCTAssertTrue(coordinator.isPaused)
        XCTAssertEqual(recorder.resumes, 0)
        XCTAssertNil(coordinator.wakeCatchUpTask)
        XCTAssertEqual(recorder.catchUps, [])
        XCTAssertEqual(recorder.published, [true])
    }

    func testCompletedCatchUpDebouncesRepeatedWakeEvents() async {
        let recorder = Recorder()
        let coordinator = makeCoordinator(recorder)

        coordinator.handle(.screensDidSleep)
        coordinator.handle(.screensDidWake)
        await drainCatchUp(coordinator)
        XCTAssertEqual(recorder.catchUps.count, 1)

        // didWake and screensDidWake usually arrive together.
        recorder.now = recorder.now.addingTimeInterval(5)
        coordinator.handle(.willSleep)
        coordinator.handle(.didWake)
        await drainCatchUp(coordinator)
        XCTAssertEqual(recorder.catchUps.count, 1)

        recorder.now = recorder.now.addingTimeInterval(BackgroundRefreshSuspensionCoordinator.wakeCatchUpDebounceInterval)
        coordinator.handle(.screensDidSleep)
        coordinator.handle(.screensDidWake)
        await drainCatchUp(coordinator)
        XCTAssertEqual(recorder.catchUps.count, 2)
        XCTAssertEqual(recorder.resumes, 3)
    }

    func testPauseDuringCatchUpCancelsItWithoutConsumingTheDebounce() async {
        let recorder = Recorder()
        recorder.holdCatchUp = true
        let coordinator = makeCoordinator(recorder)

        coordinator.handle(.screensDidSleep)
        coordinator.handle(.screensDidWake)
        let first = coordinator.wakeCatchUpTask
        XCTAssertNotNil(first)
        while recorder.catchUpGate == nil { await Task.yield() }

        coordinator.handle(.screenLocked)
        XCTAssertNil(coordinator.wakeCatchUpTask)
        recorder.catchUpGate?.resume()
        recorder.catchUpGate = nil
        await first?.value

        recorder.holdCatchUp = false
        recorder.now = recorder.now.addingTimeInterval(1)
        coordinator.handle(.screenUnlocked)
        await drainCatchUp(coordinator)
        XCTAssertEqual(recorder.catchUps.count, 2)
    }

    func testOpeningTheMenuAfterMissedWakeResumesWithoutCatchUp() {
        let recorder = Recorder()
        let coordinator = makeCoordinator(recorder)
        coordinator.handle(.screensDidSleep)
        coordinator.handle(.willSleep)
        XCTAssertTrue(coordinator.isPaused)

        // No wake notification arrived, but the desktop is visibly active.
        coordinator.reconcileUserInteraction()
        XCTAssertFalse(coordinator.isPaused)
        XCTAssertEqual(recorder.resumes, 1)
        XCTAssertEqual(recorder.published, [true, false])
        XCTAssertNil(coordinator.wakeCatchUpTask)
    }

    func testWakeOntoLockScreenAfterMissedLockPausesAndTellsTheHost() async {
        let recorder = Recorder()
        let coordinator = makeCoordinator(recorder)
        XCTAssertFalse(coordinator.isPaused)

        // The lock notification was missed; the wake snapshot reads locked.
        recorder.snapshot = Self.locked
        coordinator.handle(.didWake)
        XCTAssertTrue(coordinator.isPaused)
        XCTAssertEqual(recorder.pauses, 1)
        XCTAssertEqual(recorder.resumes, 0)
        XCTAssertNil(coordinator.wakeCatchUpTask)
        XCTAssertEqual(recorder.published, [true])

        // A further resume event that leaves it paused does not republish.
        coordinator.handle(.screensDidWake)
        XCTAssertEqual(recorder.published, [true])

        recorder.snapshot = Self.active
        coordinator.handle(.screenUnlocked)
        XCTAssertFalse(coordinator.isPaused)
        XCTAssertEqual(recorder.published, [true, false])
        await drainCatchUp(coordinator)
        XCTAssertEqual(recorder.catchUps.count, 1)
    }

    func testUserInteractionWhileStillLockedStaysPaused() {
        let recorder = Recorder()
        let coordinator = makeCoordinator(recorder)
        coordinator.handle(.screenLocked)
        recorder.snapshot = Self.locked
        coordinator.reconcileUserInteraction()
        XCTAssertTrue(coordinator.isPaused)
        XCTAssertEqual(recorder.resumes, 0)
        XCTAssertEqual(recorder.published, [true])
    }

    // MARK: - DashboardViewModel scheduling

    func testViewModelPauseCancelsAndResumeRestoresAutoRefresh() {
        let model = DashboardViewModel()
        model.startAutoRefresh(interval: 3_600, syncInterval: 3_600)
        XCTAssertTrue(model.isAutoRefreshScheduled)

        model.pauseBackgroundRefresh()
        XCTAssertTrue(model.isBackgroundRefreshPaused)
        XCTAssertFalse(model.isAutoRefreshScheduled)

        // Startup code that arms the loop while paused only records it.
        model.startAutoRefresh(interval: 3_600, syncInterval: 3_600)
        XCTAssertFalse(model.isAutoRefreshScheduled)

        model.resumeBackgroundRefresh()
        XCTAssertFalse(model.isBackgroundRefreshPaused)
        XCTAssertTrue(model.isAutoRefreshScheduled)
        model.stopAutoRefresh()
        XCTAssertFalse(model.isAutoRefreshScheduled)
    }

    func testViewModelResumeDoesNotRestartAStoppedLoop() {
        let model = DashboardViewModel()
        model.startAutoRefresh(interval: 3_600, syncInterval: 3_600)
        model.stopAutoRefresh()
        model.pauseBackgroundRefresh()
        model.resumeBackgroundRefresh()
        XCTAssertFalse(model.isAutoRefreshScheduled)
    }

    /// Runs `body` and fails within `timeout` if it does not return. Without
    /// the pause guards these paths reach `checkServerHealth`, which waits on
    /// the host transport (30 s timeout) or the 35 s account cache window.
    private func assertReturnsPromptly(
        _ description: String,
        timeout: TimeInterval = 2,
        _ body: @escaping @MainActor () async -> Void
    ) async {
        let returned = expectation(description: description)
        let task = Task { @MainActor in
            await body()
            returned.fulfill()
        }
        await fulfillment(of: [returned], timeout: timeout)
        task.cancel()
    }

    func testViewModelQueuePublicationWhilePausedDefersToPopoverOpen() async {
        let model = DashboardViewModel()
        model.pauseBackgroundRefresh()
        XCTAssertFalse(model.needsFullRefreshOnPopoverOpen)
        await assertReturnsPromptly("queue publication returns while paused") {
            await model.refreshAfterQueueChange(menuBarSummaries: .all)
        }
        XCTAssertTrue(model.needsFullRefreshOnPopoverOpen)
        XCTAssertFalse(model.isLoading)
        XCTAssertNil(model.lastRefreshed)
    }

    func testViewModelAccountUploadWhilePausedDefersToPopoverOpen() async {
        let model = DashboardViewModel()
        model.pauseBackgroundRefresh()
        XCTAssertFalse(model.needsFullRefreshOnPopoverOpen)
        await assertReturnsPromptly("account upload publication returns while paused") {
            await model.refreshAfterAccountUpload(menuBarSummaries: .all)
        }
        XCTAssertTrue(model.needsFullRefreshOnPopoverOpen)
        XCTAssertFalse(model.isLoading)
        XCTAssertNil(model.lastRefreshed)
    }
}
