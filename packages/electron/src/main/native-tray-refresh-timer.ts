export interface IntervalScheduler {
  set(callback: () => void, intervalMs: number): unknown;
  clear(handle: unknown): void;
}

const nodeScheduler: IntervalScheduler = {
  set: (callback, intervalMs) => setInterval(callback, intervalMs),
  clear: (handle) => clearInterval(handle as NodeJS.Timeout),
};

// Periodic host tray refresh. The native tray pauses it while the display
// sleeps, the screen is locked or another user session is active; the
// Electron fallback tray pauses it from powerMonitor lock/suspend events.
// Resuming refreshes once immediately so the tray is current on unlock.
export class PausableRefreshTimer {
  private handle: unknown;
  private running = false;
  private paused = false;

  constructor(
    private readonly tick: () => void,
    private readonly intervalMs: number,
    private readonly scheduler: IntervalScheduler = nodeScheduler,
  ) {}

  get isPaused(): boolean { return this.paused; }
  get isScheduled(): boolean { return this.handle !== undefined; }

  start(): void {
    this.running = true;
    this.arm();
  }

  stop(): void {
    this.running = false;
    this.paused = false;
    this.disarm();
  }

  setPaused(paused: boolean): void {
    if (!this.running || paused === this.paused) return;
    this.paused = paused;
    if (paused) { this.disarm(); return; }
    this.arm();
    this.tick();
  }

  private arm(): void {
    this.disarm();
    if (this.running && !this.paused) this.handle = this.scheduler.set(this.tick, this.intervalMs);
  }

  private disarm(): void {
    if (this.handle !== undefined) this.scheduler.clear(this.handle);
    this.handle = undefined;
  }
}

export type SessionActivityEvent = "lock-screen" | "unlock-screen" | "suspend" | "resume";

// The subset of Electron's powerMonitor the fallback tray listens to.
export interface SessionActivitySource {
  on(event: SessionActivityEvent, listener: () => void): unknown;
  removeListener(event: SessionActivityEvent, listener: () => void): unknown;
}

type SessionPauseReason = "locked" | "suspended";

// Pauses a PausableRefreshTimer while the screen is locked or the machine is
// suspended. Lock and suspend are tracked separately so waking onto the lock
// screen stays paused until it is unlocked. Interacting with the tray proves
// the desktop is visible, so it clears both reasons in case an unlock or
// resume event was missed.
export class SessionActivityPause {
  private readonly reasons = new Set<SessionPauseReason>();
  private readonly listeners: Array<[SessionActivityEvent, () => void]>;
  private observing = false;

  constructor(
    private readonly source: SessionActivitySource,
    private readonly timer: PausableRefreshTimer,
  ) {
    this.listeners = [
      ["lock-screen", () => this.update("locked", true)],
      ["unlock-screen", () => this.update("locked", false)],
      ["suspend", () => this.update("suspended", true)],
      ["resume", () => this.update("suspended", false)],
    ];
  }

  get isPaused(): boolean { return this.reasons.size > 0; }

  start(): void {
    if (this.observing) return;
    this.observing = true;
    for (const [event, listener] of this.listeners) this.source.on(event, listener);
  }

  stop(): void {
    if (!this.observing) return;
    this.observing = false;
    for (const [event, listener] of this.listeners) this.source.removeListener(event, listener);
    this.reasons.clear();
  }

  noteUserInteraction(): void {
    if (!this.isPaused) return;
    this.reasons.clear();
    this.timer.setPaused(false);
  }

  private update(reason: SessionPauseReason, active: boolean): void {
    if (active) this.reasons.add(reason);
    else this.reasons.delete(reason);
    this.timer.setPaused(this.isPaused);
  }
}
