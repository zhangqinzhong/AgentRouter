import assert from "node:assert/strict";
import test from "node:test";
import type { LiveSessionScan, LiveSessionTarget } from "@agentrouter/core/sessions/live.ts";
import { LiveSessionFeed, type LiveSessionsMessage } from "@agentrouter/electron/main/native-live-sessions.ts";
import type { IntervalScheduler } from "@agentrouter/electron/main/native-tray-refresh-timer.ts";

function fakeScheduler() {
  const active = new Map<number, () => void>();
  let next = 0;
  const scheduler: IntervalScheduler = {
    set(callback) { next += 1; active.set(next, callback); return next; },
    clear(handle) { active.delete(handle as number); },
  };
  return { scheduler, active };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

function scanOf(title: string): LiveSessionScan {
  return {
    sessions: [{ key: "claude-code:s1", agent: "claude-code", app: "claude-desktop", state: "running", title, project: "demo", since: 1 }],
    idle: 2,
    more: 0,
    targets: new Map<string, LiveSessionTarget>([["claude-code:s1", { kind: "url", url: "claude://resume?session=aaaaaaaa-1111-4111-8111-111111111111" }]]),
  };
}

test("live session feed publishes only while the island is on and only on change", async () => {
  const fake = fakeScheduler();
  const published: LiveSessionsMessage[] = [];
  let title = "First";
  let scans = 0;
  const feed = new LiveSessionFeed((message) => published.push(message), { scheduler: fake.scheduler, scan: async () => { scans += 1; return scanOf(title); } });

  await feed.poll();
  assert.equal(scans, 0, "no scan before the tray turns the island on");

  feed.setEnabled(true);
  await flush();
  assert.equal(fake.active.size, 1);
  assert.deepEqual(published.map((message) => message.sessions[0].title), ["First"]);
  assert.equal("targets" in published[0], false, "open targets never cross the pipe");

  await feed.poll();
  assert.equal(published.length, 1, "unchanged state is not resent");
  title = "Second";
  await feed.poll();
  assert.equal(published.length, 2);

  feed.resend();
  await flush();
  assert.equal(published.length, 3);

  feed.setEnabled(false);
  assert.equal(fake.active.size, 0);
});

test("live session feed honours a pause that arrived before it was enabled", async () => {
  const fake = fakeScheduler();
  let scans = 0;
  const feed = new LiveSessionFeed(() => undefined, { scheduler: fake.scheduler, scan: async () => { scans += 1; return scanOf("x"); } });
  feed.setPaused(true);
  feed.setEnabled(true);
  await flush();
  assert.equal(scans, 0);
  assert.equal(fake.active.size, 0);
  feed.setPaused(false);
  await flush();
  assert.equal(scans, 1);
  assert.equal(fake.active.size, 1);
  feed.stop();
});

test("live session feed opens only keys from the last scan", async () => {
  const fake = fakeScheduler();
  const opened: LiveSessionTarget[] = [];
  const feed = new LiveSessionFeed(() => undefined, { scheduler: fake.scheduler, scan: async () => scanOf("x"), open: async (target) => { opened.push(target); return { ok: true }; } });
  assert.equal(await feed.open("claude-code:s1"), false, "nothing to open before a scan");
  feed.setEnabled(true);
  await flush();
  assert.equal(await feed.open("claude-code:unknown"), false);
  assert.equal(await feed.open("claude-code:s1"), true);
  assert.deepEqual(opened, [{ kind: "url", url: "claude://resume?session=aaaaaaaa-1111-4111-8111-111111111111" }]);
  feed.stop();
});
