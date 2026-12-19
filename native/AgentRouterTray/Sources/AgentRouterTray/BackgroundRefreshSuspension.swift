import AppKit
import CoreGraphics

// Host side of TokenTracker v1.5.46 (62a5d503 and the aa3ef598 guards):
// TokenTracker wires these observers in TokenTrackerBarApp.swift's AppDelegate.
// AgentRouter has no such file, so the probe, observers and wake catch-up live
// here. The pure state machine stays in Upstream/Models/BackgroundRefreshPolicy.swift.

/// Samples macOS GUI session and online-display sleep state using public
/// CoreGraphics APIs (`CGSessionCopyCurrentDictionary`, `CGGetOnlineDisplayList`,
/// `CGDisplayIsAsleep`).
enum SystemActivityProbe {
    private static let screenIsLockedKey = "CGSSessionScreenIsLocked"

    static func currentSnapshot() -> SystemActivitySnapshot {
        let session = CGSessionCopyCurrentDictionary() as? [String: Any]
        let isOnConsole = session?[kCGSessionOnConsoleKey as String] as? Bool
        // WindowServer omits `CGSSessionScreenIsLocked` while unlocked and sets
        // it to true while locked; only treat absence as unlocked when the
        // session dictionary itself was readable.
        let isScreenLocked: Bool? = session.map { ($0[screenIsLockedKey] as? Bool) ?? false }
        // Online (not active) displays: sleeping displays can remain online
        // while becoming non-drawable. Headless Macs report 0 displays and
        // return `nil` (fail-open).
        return SystemActivitySnapshot(
            isOnConsole: isOnConsole,
            isScreenLocked: isScreenLocked,
            areAllDisplaysAsleep: queryAllOnlineDisplaysAsleep()
        )
    }

    private static func queryAllOnlineDisplaysAsleep() -> Bool? {
        var displayCount: UInt32 = 0
        guard CGGetOnlineDisplayList(0, nil, &displayCount) == .success,
              displayCount > 0 else {
            return nil
        }
        var displays = [CGDirectDisplayID](repeating: 0, count: Int(displayCount))
        var actualCount: UInt32 = 0
        guard CGGetOnlineDisplayList(displayCount, &displays, &actualCount) == .success,
              actualCount > 0 else {
            return nil
        }
        return displays.prefix(Int(actualCount)).allSatisfy { CGDisplayIsAsleep($0) != 0 }
    }
}

/// Owns the suspension state for the tray process: pauses the view model's
/// periodic work while nobody can see the desktop, resumes it on wake/unlock
/// (with a debounced catch-up refresh) or as soon as the user opens the menu,
/// and tells the AgentRouter host so it can pause its own tray timer too.
@MainActor
final class BackgroundRefreshSuspensionCoordinator: NSObject {
    struct Actions {
        var pause: @MainActor () -> Void
        var resume: @MainActor () -> Void
        var catchUp: @MainActor (Date) async -> Void
        /// Called only when the aggregate paused/active state flips.
        var publish: @MainActor (_ paused: Bool) -> Void
    }

    static let wakeCatchUpDebounceInterval: TimeInterval = 60
    private static let screenIsLockedNotification = Notification.Name("com.apple.screenIsLocked")
    private static let screenIsUnlockedNotification = Notification.Name("com.apple.screenIsUnlocked")

    private(set) var state: BackgroundRefreshSuspensionState
    private let snapshot: @MainActor () -> SystemActivitySnapshot
    private let now: @MainActor () -> Date
    private let actions: Actions
    private var lastWakeCatchUpAttemptAt: Date?
    private(set) var wakeCatchUpTask: Task<Void, Never>?
    private var workspaceObservers: [NSObjectProtocol] = []
    private var isObservingDistributed = false
    private var lastPublishedPaused = false

    var isPaused: Bool { state.isPaused }

    init(
        snapshot: @escaping @MainActor () -> SystemActivitySnapshot = { SystemActivityProbe.currentSnapshot() },
        now: @escaping @MainActor () -> Date = { Date() },
        actions: Actions
    ) {
        self.snapshot = snapshot
        self.now = now
        self.actions = actions
        state = BackgroundRefreshSuspensionState(initialSnapshot: snapshot())
        super.init()
        if state.isPaused {
            // Launched while the screen is already locked/asleep: defer
            // polling until the user unlocks or wakes the display.
            actions.pause()
            publishIfChanged()
        }
    }

    func startObserving() {
        guard workspaceObservers.isEmpty, !isObservingDistributed else { return }
        let workspace = NSWorkspace.shared.notificationCenter
        let events: [(Notification.Name, BackgroundRefreshSuspensionState.Event)] = [
            (NSWorkspace.willSleepNotification, .willSleep),
            (NSWorkspace.screensDidSleepNotification, .screensDidSleep),
            (NSWorkspace.sessionDidResignActiveNotification, .sessionResignedActive),
            (NSWorkspace.didWakeNotification, .didWake),
            (NSWorkspace.screensDidWakeNotification, .screensDidWake),
            (NSWorkspace.sessionDidBecomeActiveNotification, .sessionBecameActive),
        ]
        for (name, event) in events {
            workspaceObservers.append(workspace.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { self?.handle(event) }
            })
        }
        // Deliver lock/unlock immediately so App Nap never drops or defers the
        // transitions for an accessory (menu bar) process.
        let distributed = DistributedNotificationCenter.default()
        distributed.addObserver(
            self,
            selector: #selector(handleScreenDidLock(_:)),
            name: Self.screenIsLockedNotification,
            object: nil,
            suspensionBehavior: .deliverImmediately
        )
        distributed.addObserver(
            self,
            selector: #selector(handleScreenDidUnlock(_:)),
            name: Self.screenIsUnlockedNotification,
            object: nil,
            suspensionBehavior: .deliverImmediately
        )
        isObservingDistributed = true
    }

    @objc private func handleScreenDidLock(_ notification: Notification) {
        handle(.screenLocked)
    }

    @objc private func handleScreenDidUnlock(_ notification: Notification) {
        handle(.screenUnlocked)
    }

    func stopObserving() {
        workspaceObservers.forEach { NSWorkspace.shared.notificationCenter.removeObserver($0) }
        workspaceObservers.removeAll()
        if isObservingDistributed {
            DistributedNotificationCenter.default().removeObserver(self)
            isObservingDistributed = false
        }
        wakeCatchUpTask?.cancel()
        wakeCatchUpTask = nil
    }

    func handle(_ event: BackgroundRefreshSuspensionState.Event) {
        switch event {
        case .willSleep, .screensDidSleep, .screenLocked, .sessionResignedActive:
            handlePauseEvent(event)
        case .didWake, .screensDidWake, .screenUnlocked, .sessionBecameActive:
            handleResumeEvent(event)
        case .userInteraction:
            reconcileUserInteraction()
        }
    }

    /// The user acted on the tray (opened the menu, requested a sync) while
    /// paused, which proves the desktop is visible even if a wake/unlock
    /// notification was missed. The caller performs its own refresh.
    func reconcileUserInteraction() {
        state.apply(.userInteraction, snapshot: snapshot())
        publishIfChanged()
        guard !state.isPaused else { return }
        actions.resume()
    }

    private func handlePauseEvent(_ event: BackgroundRefreshSuspensionState.Event) {
        state.apply(event)
        guard state.isPaused else { return }
        wakeCatchUpTask?.cancel()
        wakeCatchUpTask = nil
        actions.pause()
        publishIfChanged()
    }

    private func handleResumeEvent(_ event: BackgroundRefreshSuspensionState.Event) {
        state.apply(event, snapshot: snapshot())
        if state.isPaused {
            // Stay paused during Dark Wake (displays off) or waking onto the
            // Lock Screen; do not consume the wake catch-up debounce window.
            // The snapshot can add a reason whose pause notification was
            // missed, so tell the host when this flips the state to paused.
            actions.pause()
            publishIfChanged()
            return
        }
        actions.resume()
        publishIfChanged()
        scheduleWakeCatchUp()
    }

    private func scheduleWakeCatchUp() {
        guard !state.isPaused else { return }
        let started = now()
        if let lastWakeCatchUpAttemptAt,
           started.timeIntervalSince(lastWakeCatchUpAttemptAt) < Self.wakeCatchUpDebounceInterval {
            return
        }
        guard wakeCatchUpTask == nil else { return }
        wakeCatchUpTask = Task { @MainActor [weak self] in
            guard let self else { return }
            defer { if !Task.isCancelled { self.wakeCatchUpTask = nil } }
            guard !Task.isCancelled, !self.state.isPaused else { return }
            await self.actions.catchUp(started)
            // Only debounce catch-ups that ran to completion.
            if !Task.isCancelled { self.lastWakeCatchUpAttemptAt = started }
        }
    }

    private func publishIfChanged() {
        let paused = state.isPaused
        guard paused != lastPublishedPaused else { return }
        lastPublishedPaused = paused
        actions.publish(paused)
    }
}
