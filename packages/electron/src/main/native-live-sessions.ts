import { openLiveSessionTarget, scanLiveSessions, type LiveSession, type LiveSessionOpenResult, type LiveSessionScan, type LiveSessionTarget } from "@agentrouter/core/sessions/live";
import { PausableRefreshTimer, type IntervalScheduler } from "./native-tray-refresh-timer";

export interface LiveSessionsMessage {
  type: "sessions";
  sessions: LiveSession[];
  idle: number;
  more: number;
}

export interface LiveSessionFeedDeps {
  scan?: () => Promise<LiveSessionScan>;
  open?: (target: LiveSessionTarget) => Promise<LiveSessionOpenResult>;
  scheduler?: IntervalScheduler;
  intervalMs?: number;
}

// Polls live agent sessions for the native island while the island is on.
// Only display fields and opaque keys reach the tray; the open targets
// (deep links, process ids, rollout paths) stay in this process.
export class LiveSessionFeed {
  private readonly timer: PausableRefreshTimer;
  private readonly scan: () => Promise<LiveSessionScan>;
  private readonly openTarget: (target: LiveSessionTarget) => Promise<LiveSessionOpenResult>;
  private enabled = false;
  private paused = false;
  private scanning = false;
  private last = "";
  private targets = new Map<string, LiveSessionTarget>();

  constructor(private readonly publish: (message: LiveSessionsMessage) => void, deps: LiveSessionFeedDeps = {}) {
    this.scan = deps.scan ?? (() => scanLiveSessions());
    this.openTarget = deps.open ?? openLiveSessionTarget;
    this.timer = new PausableRefreshTimer(() => { void this.poll(); }, deps.intervalMs ?? 3000, deps.scheduler);
  }

  get isEnabled(): boolean { return this.enabled; }

  setEnabled(enabled: boolean): void {
    if (enabled === this.enabled) return;
    this.enabled = enabled;
    if (!enabled) {
      this.timer.stop();
      this.targets.clear();
      this.last = "";
      return;
    }
    this.timer.start();
    if (this.paused) this.timer.setPaused(true);
    else void this.poll();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.timer.setPaused(paused);
  }

  // The tray restarted or asked again: send the current state even if unchanged.
  resend(): void {
    this.last = "";
    void this.poll();
  }

  async poll(): Promise<void> {
    if (!this.enabled || this.scanning) return;
    this.scanning = true;
    try {
      const result = await this.scan();
      if (!this.enabled) return;
      this.targets = result.targets;
      const message: LiveSessionsMessage = { type: "sessions", sessions: result.sessions, idle: result.idle, more: result.more };
      const serialized = JSON.stringify(message);
      if (serialized !== this.last) {
        this.last = serialized;
        this.publish(message);
      }
    } catch {
      // A transient read failure leaves the last published state in place.
    } finally {
      this.scanning = false;
    }
  }

  async open(key: string): Promise<boolean> {
    const target = this.targets.get(key);
    if (!target) return false;
    const result = await this.openTarget(target).catch(() => ({ ok: false as const, reason: "failed" }));
    if (result.ok) void this.poll();
    return result.ok;
  }

  stop(): void {
    this.setEnabled(false);
  }
}
