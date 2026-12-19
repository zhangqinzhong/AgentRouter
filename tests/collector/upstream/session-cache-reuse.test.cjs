// Adapted from TokenTracker 5425dd0b (#1315, v1.5.61): the session browser
// reuses cached rows when only session_index.jsonl or a transcript's ctime
// changed, and keeps partial grouped scans partial until a refresh.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  buildSessionAnalytics,
  scanClaudeSession,
  scanCodexSession,
  cachedEntryReuse,
} = require("../../../packages/core/src/vendor/tokentracker/lib/session-analytics");

function tempHome(t, prefix) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return home;
}

const sidecarPathFor = (home) => path.join(home, ".agentrouter", "collector", "tracker", "session.queue.jsonl");
const readRows = (file) => fs.readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line));
const writeRows = (file, rows) => fs.writeFileSync(file, `${rows.map((row) => JSON.stringify(row)).join("\n")}\n`);

function writeCodexRollout(home, sessionId) {
  const sessionsDir = path.join(home, ".codex", "sessions", "2026", "07", "18");
  fs.mkdirSync(sessionsDir, { recursive: true });
  const file = path.join(sessionsDir, `rollout-2026-07-18T06-00-00-${sessionId}.jsonl`);
  fs.writeFileSync(file, `${[
    { timestamp: "2026-07-18T06:00:00Z", type: "session_meta", payload: { id: sessionId, cwd: home, model_provider: "openai" } },
    { timestamp: "2026-07-18T06:00:01Z", type: "turn_context", payload: { turn_id: "turn-1", cwd: home, model: "gpt-5.6-sol" } },
  ].map((row) => JSON.stringify(row)).join("\n")}\n`);
  return file;
}

test("a Codex title rename reuses every cached rollout and re-reads only its title", async (t) => {
  const home = tempHome(t, "ar-codex-title-reuse-");
  const first = "abababab-cdcd-4efe-8a0a-121212121212";
  const second = "cdcdcdcd-abab-4efe-8a0a-343434343434";
  writeCodexRollout(home, first);
  writeCodexRollout(home, second);
  const indexPath = path.join(home, ".codex", "session_index.jsonl");
  fs.writeFileSync(indexPath, `${JSON.stringify({ id: first, thread_name: "Original title" })}\n`);

  await buildSessionAnalytics({ home, force: true });
  const sidecarPath = sidecarPathFor(home);
  const cachedRows = readRows(sidecarPath);
  assert.equal(cachedRows.length, 2);
  for (const row of cachedRows) row.turns = 4242;
  writeRows(sidecarPath, cachedRows);

  // session_index.jsonl is shared by every rollout. Naming one thread must
  // update that title without re-parsing each rollout's usage.
  fs.writeFileSync(indexPath, `${[
    { id: first, thread_name: "Renamed title with more detail" },
    { id: second, thread_name: "Second thread" },
  ].map((row) => JSON.stringify(row)).join("\n")}\n`);
  const refreshed = await buildSessionAnalytics({ home, cacheTtlMs: 0 });
  const byId = new Map(refreshed.map((row) => [row.session_id, row]));
  assert.equal(byId.get(first).title, "Renamed title with more detail");
  assert.equal(byId.get(second).title, "Second thread");
  assert.equal(byId.get(first).turns, 4242);
  assert.equal(byId.get(second).turns, 4242);
});

test("a ctime-only touch reuses the cached session; changed content or mtime rescans it", async (t) => {
  const home = tempHome(t, "ar-session-ctime-");
  const projectDir = path.join(home, ".claude", "projects", "project-a");
  fs.mkdirSync(projectDir, { recursive: true });
  const filePath = path.join(projectDir, "session-a.jsonl");
  const transcript = (inputTokens) => `${[
    { type: "user", sessionId: "session-a", cwd: projectDir, timestamp: "2026-07-18T05:00:00Z", message: { content: "build" } },
    { type: "assistant", sessionId: "session-a", cwd: projectDir, timestamp: "2026-07-18T05:00:01Z", message: { id: "m1", model: "claude-ctime", usage: { input_tokens: inputTokens, output_tokens: 2 }, content: [] } },
  ].map((row) => JSON.stringify(row)).join("\n")}\n`;
  fs.writeFileSync(filePath, transcript(10));
  // Whole seconds, so utimes can put the exact mtime back after a rewrite.
  const fixedTime = new Date("2026-07-18T05:00:02Z");
  fs.utimesSync(filePath, fixedTime, fixedTime);

  await buildSessionAnalytics({ home, force: true });
  const sidecarPath = sidecarPathFor(home);
  const metaPath = `${sidecarPath}.meta.json`;
  const storedEntry = () => Object.values(JSON.parse(fs.readFileSync(metaPath, "utf8")).files)[0];
  assert.match(storedEntry().content_digest, /^[0-9a-f]{64}$/);
  const markCached = () => {
    const rows = readRows(sidecarPath);
    rows[0].title = "cached-proof";
    writeRows(sidecarPath, rows);
  };
  // Rewrite the stored per-file key and drop the whole-inventory signature so
  // the build reaches the per-entry comparison, independent of whether the
  // filesystem moves ctime.
  const setStoredKey = (rewrite) => {
    const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
    const [entry] = Object.values(meta.files);
    entry.stat_key = rewrite(entry.stat_key);
    meta.signature = "stale";
    fs.writeFileSync(metaPath, JSON.stringify(meta));
  };
  const moveStoredCtime = (key) => { const [size, mtime] = key.split(":"); return `${size}:${mtime}:1`; };

  // Mirrors, backups and xattr writers change ctime but never the bytes. The
  // storage size is still re-read from stat, as the allocation can change.
  markCached();
  const cachedRows = readRows(sidecarPath);
  const storedBytes = cachedRows[0].session_store_bytes;
  cachedRows[0].session_store_bytes = 1;
  writeRows(sidecarPath, cachedRows);
  setStoredKey(moveStoredCtime);
  const touched = await buildSessionAnalytics({ home, cacheTtlMs: 0 });
  assert.equal(touched[0].title, "cached-proof");
  assert.equal(touched[0].session_store_bytes, storedBytes);

  // A restore can rewrite the file in place and put size and mtime back. The
  // content digest catches it.
  markCached();
  fs.writeFileSync(filePath, transcript(90));
  fs.utimesSync(filePath, fixedTime, fixedTime);
  setStoredKey(moveStoredCtime);
  const restored = await buildSessionAnalytics({ home, cacheTtlMs: 0 });
  assert.equal(restored[0].title, null);
  assert.equal(restored[0].total_tokens, 92);

  // An entry cached without a digest only matches exactly.
  markCached();
  const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
  for (const entry of Object.values(meta.files)) delete entry.content_digest;
  fs.writeFileSync(metaPath, JSON.stringify(meta));
  setStoredKey(moveStoredCtime);
  const legacy = await buildSessionAnalytics({ home, cacheTtlMs: 0 });
  assert.equal(legacy[0].title, null);

  // A new mtime still means new content, even at the same size.
  markCached();
  fs.utimesSync(filePath, fixedTime, new Date(fixedTime.getTime() + 5_000));
  const rescanned = await buildSessionAnalytics({ home, cacheTtlMs: 0 });
  assert.equal(rescanned[0].title, null);
});

test("grouped Claude and Codex scans that skip an unreadable file report it", async (t) => {
  const dir = tempHome(t, "ar-session-partial-");
  const filePath = path.join(dir, "session-p.jsonl");
  fs.writeFileSync(filePath, `${JSON.stringify({ type: "assistant", sessionId: "session-p", timestamp: "2026-07-18T05:00:01Z", message: { id: "m1", model: "claude-partial", usage: { input_tokens: 3, output_tokens: 2 }, content: [] } })}\n`);
  // A directory passes the stat check but fails to read (EISDIR) everywhere.
  const unreadable = path.join(dir, "mirror");
  fs.mkdirSync(unreadable);

  const complete = await scanClaudeSession([filePath]);
  assert.equal(complete.skippedFiles, undefined);
  const partial = await scanClaudeSession([filePath, unreadable]);
  assert.equal(partial.total_tokens, 5);
  assert.equal(partial.skippedFiles, 1);
  assert.equal("skippedFiles" in JSON.parse(JSON.stringify(partial)), false);

  const rolloutPath = path.join(dir, "rollout-partial.jsonl");
  fs.writeFileSync(rolloutPath, `${[
    { timestamp: "2026-07-18T06:00:00Z", type: "session_meta", payload: { id: "partial-codex", cwd: dir, model_provider: "openai" } },
    { timestamp: "2026-07-18T06:00:01Z", type: "turn_context", payload: { turn_id: "turn-1", cwd: dir, model: "gpt-partial" } },
  ].map((row) => JSON.stringify(row)).join("\n")}\n`);
  assert.equal((await scanCodexSession([rolloutPath])).skippedFiles, undefined);
  assert.equal((await scanCodexSession([rolloutPath, unreadable])).skippedFiles, 1);
});

test("a cached partial scan stays partial until a refresh rescans it", async (t) => {
  const home = tempHome(t, "ar-session-partial-cache-");
  const projectDir = path.join(home, ".claude", "projects", "project-a");
  fs.mkdirSync(projectDir, { recursive: true });
  fs.writeFileSync(path.join(projectDir, "session-a.jsonl"), `${JSON.stringify({ type: "assistant", sessionId: "session-a", cwd: projectDir, timestamp: "2026-07-18T05:00:01Z", message: { id: "m1", model: "claude-partial", usage: { input_tokens: 3, output_tokens: 2 }, content: [] } })}\n`);
  await buildSessionAnalytics({ home, force: true });
  const sidecarPath = sidecarPathFor(home);
  const metaPath = `${sidecarPath}.meta.json`;
  // Simulate a grouped scan that skipped one unreadable file: the stored entry
  // carries the count and no digest, and the stat key is unchanged.
  const rows = readRows(sidecarPath);
  rows[0].title = "cached-proof";
  writeRows(sidecarPath, rows);
  const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
  const [entry] = Object.values(meta.files);
  delete entry.content_digest;
  entry.skipped_files = 1;
  meta.skipped_files = 1;
  meta.signature = "stale";
  fs.writeFileSync(metaPath, JSON.stringify(meta));

  const reused = await buildSessionAnalytics({ home, cacheTtlMs: 0, recheck: false });
  assert.equal(reused[0].title, "cached-proof");
  assert.equal(reused.skippedFiles, 1);

  const refreshed = await buildSessionAnalytics({ home, cacheTtlMs: 0, recheck: true });
  assert.equal(refreshed[0].title, null);
  assert.equal(refreshed.skippedFiles, 0);
});

test("cachedEntryReuse keeps exact keys for batch sources and rescans size or mtime changes", () => {
  const codexBefore = "100:5:1|title-index:40:7:2";
  assert.deepEqual(cachedEntryReuse("codex", codexBefore, codexBefore, 1), { title: false, verify: false });
  assert.deepEqual(cachedEntryReuse("codex", codexBefore, "100:5:9|title-index:40:7:2", 1), { title: false, verify: true });
  assert.deepEqual(cachedEntryReuse("codex", codexBefore, "100:5:1|title-index:41:8:3", 1), { title: true, verify: false });
  assert.equal(cachedEntryReuse("codex", codexBefore, "101:5:1|title-index:40:7:2", 1), null);
  assert.equal(cachedEntryReuse("codex", codexBefore, "100:6:1|title-index:40:7:2", 1), null);
  assert.equal(cachedEntryReuse("codex", codexBefore, "missing|title-index:40:7:2", 1), null);
  // Only Codex keys carry a title index; other trailing parts must match.
  assert.equal(cachedEntryReuse("grok", "1:2:3|summary:4:5:6|signals:missing", "1:2:3|summary:4:5:7|signals:missing", 1), null);
  assert.deepEqual(cachedEntryReuse("grok", "1:2:3|summary:4:5:6|signals:missing", "1:2:9|summary:4:5:6|signals:missing", 1), { title: false, verify: true });
  for (const source of ["zcode", "opencode", "kimi", "omp"]) {
    assert.equal(cachedEntryReuse(source, "1:2:3|wal:missing", "1:2:4|wal:missing", 1), null);
  }
  assert.equal(cachedEntryReuse("claude", undefined, "1:2:3", 1), null);
});
