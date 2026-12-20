import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { scanLiveSessions } from "@agentrouter/core/sessions/live.ts";

const MINUTE = 60_000;
const DESKTOP_HOST = "local_aaaaaaaa-1111-4111-8111-111111111111";
const DESKTOP_STEM = DESKTOP_HOST.slice("local_".length);

function fixture() {
  const home = mkdtempSync(path.join(os.tmpdir(), "ar-live-sessions-"));
  const configDir = path.join(home, ".agentrouter");
  const write = (relative, value) => {
    const file = path.join(home, relative);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value));
    return file;
  };
  return { home, configDir, write };
}

function registry(pid, fields) {
  return { pid, kind: "interactive", cwd: "/work/demo", startedAt: 1, updatedAt: 1, ...fields };
}

test("Claude registry entries become running, waiting and unread sessions", async () => {
  const now = Date.now();
  const { home, configDir, write } = fixture();
  const desktop = "Library/Application Support/ClaudeNetwork";
  write(`${desktop}/code/sessions/101.json`, registry(101, { sessionId: "s-busy", status: "busy", statusUpdatedAt: now - 2 * MINUTE, entrypoint: "claude-desktop", hostSessionId: DESKTOP_HOST, name: "Busy work" }));
  write(`${desktop}/code/sessions/102.json`, registry(102, { sessionId: "s-wait", status: "waiting", waitingFor: "input needed", statusUpdatedAt: now - MINUTE, entrypoint: "cli", name: "Needs answer" }));
  write(`${desktop}/code/sessions/103.json`, registry(103, { sessionId: "s-unread", status: "idle", statusUpdatedAt: now - 40 * MINUTE, entrypoint: "claude-desktop", hostSessionId: "local_bbbbbbbb-2222-4222-8222-222222222222" }));
  write(`${desktop}/code/sessions/104.json`, registry(104, { sessionId: "s-seen", status: "idle", statusUpdatedAt: now - MINUTE, entrypoint: "claude-desktop", hostSessionId: "local_cccccccc-3333-4333-8333-333333333333" }));
  write(`${desktop}/code/sessions/105.json`, registry(105, { sessionId: "s-dead", status: "busy", statusUpdatedAt: now }));
  write(`${desktop}/code/sessions/106.json`, registry(106, { sessionId: "s-spare", status: "busy", spare: true }));
  write(`${desktop}/code/sessions/107.json`, registry(107, { sessionId: "s-headless", status: "busy", kind: "print" }));
  const index = `${desktop}/desktop/claude-code-sessions/acct/org`;
  write(`${index}/local_bbbbbbbb-2222-4222-8222-222222222222.json`, { title: "Finished report", lastTurnEdgeAt: now - 30 * MINUTE, lastFocusedAt: now - 50 * MINUTE });
  write(`${index}/local_cccccccc-3333-4333-8333-333333333333.json`, { title: "Already read", lastTurnEdgeAt: now - 5 * MINUTE, lastFocusedAt: now - MINUTE });
  write(".agentrouter/profiles/work/claude/sessions/201.json", registry(201, { sessionId: "s-profile", status: "busy", statusUpdatedAt: now - 3 * MINUTE, cwd: "/work/api" }));

  const scan = await scanLiveSessions({ now, home, configDir, env: {}, isAlive: (pid) => pid !== 105 });
  const byKey = Object.fromEntries(scan.sessions.map((session) => [session.key, session]));

  assert.deepEqual(scan.sessions.map((session) => session.state), ["waiting", "done", "running", "running"]);
  assert.equal(byKey["claude-code:s-wait"].waitingFor, "input needed");
  assert.equal(byKey["claude-code:s-wait"].app, "terminal");
  assert.deepEqual(scan.targets.get("claude-code:s-wait"), { kind: "process", pid: 102 });
  assert.equal(byKey["claude-code:s-unread"].title, "Finished report");
  assert.equal(byKey["claude-code:s-busy"].title, "Busy work");
  assert.deepEqual(scan.targets.get("claude-code:s-busy"), { kind: "url", url: `claude://resume?session=${DESKTOP_STEM}` });
  assert.equal(byKey["claude-code:s-profile"].profileId, "work");
  assert.equal(byKey["claude-code:s-profile"].project, "api");
  assert.equal(scan.idle, 1, "the viewed Desktop session counts as idle");
  for (const hidden of ["s-dead", "s-spare", "s-headless"]) assert.equal(byKey[`claude-code:${hidden}`], undefined);
});

test("Codex rollouts report running and finished tasks with thread titles", async () => {
  const now = Date.now();
  const { home, configDir, write } = fixture();
  const day = new Date(now);
  const dir = `.codex/sessions/${day.getFullYear()}/${String(day.getMonth() + 1).padStart(2, "0")}/${String(day.getDate()).padStart(2, "0")}`;
  const meta = (id, originator) => JSON.stringify({ type: "session_meta", payload: { id, cwd: "/work/site", originator } });
  const event = (type, at) => JSON.stringify({ timestamp: new Date(at).toISOString(), type: "event_msg", payload: { type } });
  const running = "01a29000-0000-7000-8000-000000000001";
  const finished = "01a29000-0000-7000-8000-000000000002";
  const old = "01a29000-0000-7000-8000-000000000003";
  const stale = "01a29000-0000-7000-8000-000000000004";
  write(`${dir}/rollout-a-${running}.jsonl`, [meta(running, "Codex Desktop"), event("task_complete", now - 20 * MINUTE), event("task_started", now - 4 * MINUTE), "{\"type\":\"event_msg\",\"payload\":{\"type\":\"token_count\"}}"].join("\n") + "\n");
  write(`${dir}/rollout-b-${finished}.jsonl`, [meta(finished, "codex_cli_rs"), event("task_started", now - 9 * MINUTE), event("task_complete", now - 2 * MINUTE)].join("\n") + "\n");
  write(`${dir}/rollout-c-${old}.jsonl`, [meta(old, "codex_cli_rs"), event("task_complete", now - 90 * MINUTE)].join("\n") + "\n");
  const staleFile = write(`${dir}/rollout-d-${stale}.jsonl`, [meta(stale, "codex_cli_rs"), event("task_started", now - 2 * 60 * MINUTE)].join("\n") + "\n");
  const staleTime = new Date(now - 2 * 60 * MINUTE);
  utimesSync(staleFile, staleTime, staleTime);
  write(".codex/session_index.jsonl", `${JSON.stringify({ id: running, thread_name: "Fix the build" })}\n`);

  const scan = await scanLiveSessions({ now, home, configDir, env: {}, isAlive: () => false });
  const byKey = Object.fromEntries(scan.sessions.map((session) => [session.key, session]));

  assert.equal(byKey[`codex:${running}`].state, "running");
  assert.equal(byKey[`codex:${running}`].title, "Fix the build");
  assert.equal(byKey[`codex:${running}`].app, "codex-desktop");
  assert.deepEqual(scan.targets.get(`codex:${running}`), { kind: "url", url: `codex://threads/${running}` });
  assert.equal(byKey[`codex:${finished}`].state, "done");
  assert.equal(byKey[`codex:${finished}`].title, "site");
  assert.equal(scan.targets.get(`codex:${finished}`).kind, "file");
  assert.equal(byKey[`codex:${old}`], undefined);
  assert.equal(byKey[`codex:${stale}`], undefined);
  assert.equal(scan.idle, 2);
});

test("the scan keeps only the most urgent sessions and their targets", async () => {
  const now = Date.now();
  const { home, configDir, write } = fixture();
  for (let index = 0; index < 5; index += 1) {
    write(`.claude/sessions/${300 + index}.json`, registry(300 + index, { sessionId: `s-${index}`, status: index === 4 ? "waiting" : "busy", statusUpdatedAt: now - index * MINUTE }));
  }
  const scan = await scanLiveSessions({ now, home, configDir, env: {}, isAlive: () => true, limit: 2 });
  assert.deepEqual(scan.sessions.map((session) => session.key), ["claude-code:s-4", "claude-code:s-0"]);
  assert.deepEqual([...scan.targets.keys()].sort(), ["claude-code:s-0", "claude-code:s-4"]);
  assert.equal(scan.more, 3);
});
