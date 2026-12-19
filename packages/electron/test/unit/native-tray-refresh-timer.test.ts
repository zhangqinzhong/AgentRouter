import assert from "node:assert/strict";
import test from "node:test";
import { EventEmitter } from "node:events";
import { PausableRefreshTimer, SessionActivityPause, type IntervalScheduler, type SessionActivitySource } from "@agentrouter/electron/main/native-tray-refresh-timer.ts";

function fakeScheduler() {
  const active = new Map<number, () => void>();
  let next = 0;
  const scheduler: IntervalScheduler = {
    set(callback) { next += 1; active.set(next, callback); return next; },
    clear(handle) { active.delete(handle as number); },
  };
  return { scheduler, active, fire: () => { for (const callback of active.values()) callback(); } };
}

test("native tray host refresh stops while the tray reports a paused session", () => {
  const fake = fakeScheduler();
  let ticks = 0;
  const timer = new PausableRefreshTimer(() => { ticks += 1; }, 15000, fake.scheduler);
  timer.start();
  assert.equal(fake.active.size, 1);
  fake.fire();
  assert.equal(ticks, 1);

  timer.setPaused(true);
  assert.equal(timer.isPaused, true);
  assert.equal(timer.isScheduled, false);
  assert.equal(fake.active.size, 0);
  fake.fire();
  assert.equal(ticks, 1);

  // A repeated pause notification neither re-arms nor ticks.
  timer.setPaused(true);
  assert.equal(fake.active.size, 0);
  assert.equal(ticks, 1);
});

test("native tray host refresh resumes with one immediate refresh", () => {
  const fake = fakeScheduler();
  let ticks = 0;
  const timer = new PausableRefreshTimer(() => { ticks += 1; }, 15000, fake.scheduler);
  timer.start();
  timer.setPaused(true);
  timer.setPaused(false);
  assert.equal(ticks, 1);
  assert.equal(timer.isScheduled, true);
  assert.equal(fake.active.size, 1);

  // Already active: no duplicate interval or extra refresh.
  timer.setPaused(false);
  assert.equal(ticks, 1);
  assert.equal(fake.active.size, 1);
});

test("native tray host refresh ignores pause state before start and after stop", () => {
  const fake = fakeScheduler();
  let ticks = 0;
  const timer = new PausableRefreshTimer(() => { ticks += 1; }, 15000, fake.scheduler);
  timer.setPaused(true);
  assert.equal(timer.isPaused, false);

  timer.start();
  timer.setPaused(true);
  timer.stop();
  assert.equal(timer.isPaused, false);
  assert.equal(fake.active.size, 0);
  timer.setPaused(false);
  assert.equal(ticks, 0);
  assert.equal(fake.active.size, 0);

  // A restarted tray child starts active again.
  timer.start();
  assert.equal(fake.active.size, 1);
});

function fallbackTray() {
  const fake = fakeScheduler();
  const power = new EventEmitter();
  const counter = { ticks: 0 };
  const timer = new PausableRefreshTimer(() => { counter.ticks += 1; }, 15000, fake.scheduler);
  const activity = new SessionActivityPause(power as SessionActivitySource, timer);
  timer.start();
  activity.start();
  return { fake, power, counter, timer, activity };
}

test("fallback tray refresh pauses while the screen is locked and refreshes once on unlock", () => {
  const { fake, power, counter, timer } = fallbackTray();
  power.emit("lock-screen");
  assert.equal(timer.isPaused, true);
  assert.equal(fake.active.size, 0);
  fake.fire();
  assert.equal(counter.ticks, 0);

  power.emit("unlock-screen");
  assert.equal(timer.isPaused, false);
  assert.equal(counter.ticks, 1);
  assert.equal(fake.active.size, 1);
});

test("fallback tray refresh stays paused when the machine resumes onto the lock screen", () => {
  const { fake, power, counter, timer } = fallbackTray();
  power.emit("lock-screen");
  power.emit("suspend");
  power.emit("resume");
  assert.equal(timer.isPaused, true);
  assert.equal(fake.active.size, 0);
  assert.equal(counter.ticks, 0);

  power.emit("unlock-screen");
  assert.equal(timer.isPaused, false);
  assert.equal(counter.ticks, 1);
});

test("fallback tray refresh pauses across suspend without a lock", () => {
  const { power, counter, timer } = fallbackTray();
  power.emit("suspend");
  assert.equal(timer.isPaused, true);
  power.emit("resume");
  assert.equal(timer.isPaused, false);
  assert.equal(counter.ticks, 1);
});

test("using the fallback tray resumes refresh after a missed unlock", () => {
  const { power, counter, timer, activity } = fallbackTray();
  power.emit("lock-screen");
  activity.noteUserInteraction();
  assert.equal(timer.isPaused, false);
  assert.equal(counter.ticks, 1);

  // Interaction while already active does not add a refresh.
  activity.noteUserInteraction();
  assert.equal(counter.ticks, 1);
});

test("fallback tray stops listening for power events when destroyed", () => {
  const { fake, power, counter, timer, activity } = fallbackTray();
  assert.equal(power.listenerCount("lock-screen"), 1);
  activity.start();
  assert.equal(power.listenerCount("lock-screen"), 1);
  activity.stop();
  timer.stop();
  for (const event of ["lock-screen", "unlock-screen", "suspend", "resume"]) {
    assert.equal(power.listenerCount(event), 0);
  }
  power.emit("lock-screen");
  power.emit("unlock-screen");
  assert.equal(counter.ticks, 0);
  assert.equal(fake.active.size, 0);
});
