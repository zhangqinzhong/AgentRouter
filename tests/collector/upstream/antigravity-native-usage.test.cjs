// Adapted from TokenTracker 0a01bda9 (#1121, v1.5.50): native ModelUsageStats
// field mapping, cache writes, response-id dedup and db-only agy CLI sessions.
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { DatabaseSync } = require("node:sqlite");

const vendor = path.join(__dirname, "../../../packages/core/src/vendor/tokentracker");
const {
  parseAntigravityIncremental,
  listAntigravityTranscripts,
  extractAntigravityGenInfo,
} = require(path.join(vendor, "lib/rollout"));
const { rebuildAntigravity } = require(path.join(vendor, "rebuild-antigravity.cjs"));

const ID = "12345678-1234-4234-8234-123456789abc";
const AT = "2026-11-13T08:00:00Z";
const SECRET = "private prompt and tool arguments must never survive";

function vi(n) {
  let value = BigInt(n);
  const out = [];
  do {
    const byte = Number(value & 127n);
    value >>= 7n;
    out.push(byte | (value ? 128 : 0));
  } while (value);
  return Buffer.from(out);
}
const number = (n, value) => Buffer.concat([vi(n * 8), vi(value)]);
function bytes(n, value) {
  const b = Buffer.isBuffer(value) ? value : Buffer.from(value);
  return Buffer.concat([vi(n * 8 + 2), vi(b.length), b]);
}
const stamp = (at = AT) => number(1, Date.parse(at) / 1000);
// ModelUsageStats wire contract: model=1, input=2, output=3,
// cache-write=4, cache-read=5, thinking=9, response=10, response-id=11.
function generation({ input = 100, response = "response-a", step = 0, at = AT } = {}) {
  return bytes(1, Buffer.concat([
    bytes(19, "claude-opus-4-6"),
    bytes(4, Buffer.concat([number(1, 1026), number(2, input), number(3, 30), number(4, 5),
      number(5, 200), number(9, 10), number(10, 20), bytes(11, response)])),
    bytes(9, bytes(4, stamp(at))),
    ...(step == null ? [] : [bytes(20, Buffer.concat([bytes(1, "last_step_index"), bytes(2, String(step))]))]),
  ]));
}
// 100 input + 200 cache read + 5 cache write + 20 visible + 10 thinking.
const TOTAL = 335;

function runSql(db, sql) {
  const handle = new DatabaseSync(db);
  try { handle.exec(sql); } finally { handle.close(); }
}
function insertGeneration(db, idx, proto) {
  runSql(db, `INSERT INTO gen_metadata VALUES (${idx}, X'${proto.toString("hex")}')`);
}

function fixture(t, { variant = "antigravity-cli", transcript = false, generations = [generation()] } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "ar-antigravity-native-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const root = path.join(home, ".gemini", variant);
  const db = path.join(root, "conversations", `${ID}.db`);
  fs.mkdirSync(path.dirname(db), { recursive: true });
  runSql(db, "CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB); CREATE TABLE steps (idx INTEGER PRIMARY KEY, metadata BLOB);");
  generations.forEach((proto, idx) => insertGeneration(db, idx, proto));
  const file = path.join(root, "brain", ID, ".system_generated", "logs", "transcript.jsonl");
  if (transcript) writeTranscript(file, [1]);
  return { home, root, db, file, queuePath: path.join(home, "queue.jsonl") };
}
function plannerLines(steps) {
  return steps.flatMap((step) => [
    { type: "USER_INPUT", step_index: step - 1, created_at: AT, content: SECRET },
    { type: "PLANNER_RESPONSE", step_index: step, created_at: AT, content: SECRET, thinking: SECRET },
  ]);
}
function writeTranscript(file, steps) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, plannerLines(steps).map((line) => JSON.stringify(line)).join("\n") + "\n");
}
function latestRows(queuePath) {
  if (!fs.existsSync(queuePath)) return [];
  const latest = new Map();
  for (const line of fs.readFileSync(queuePath, "utf8").split("\n").filter(Boolean)) {
    const row = JSON.parse(line);
    latest.set(`${row.project_key ?? ""}|${row.source}|${row.model}|${row.hour_start}`, row);
  }
  return [...latest.values()];
}
const sum = (rows, field = "total_tokens") => rows.reduce((total, row) => total + Number(row[field] || 0), 0);
async function sync(home, queuePath, cursors) {
  const files = await listAntigravityTranscripts(path.join(home, ".gemini"));
  await parseAntigravityIncremental({ sessionFiles: files, cursors, queuePath, source: "antigravity" });
  return { files, rows: latestRows(queuePath) };
}

test("native wire counters exclude the model enum and keep thinking, visible output and cache writes apart", () => {
  const info = extractAntigravityGenInfo(generation());
  assert.equal(info.uncachedInput, 100);
  assert.equal(info.cachedInput, 200);
  assert.equal(info.cacheWrite, 5);
  assert.equal(info.outputTokens, 30);
  assert.equal(info.reasoningOutput, 10);
  assert.equal(info.textOutput, 20);
  assert.equal(info.responseId, "response-a");
});

test("a transcript-backed turn bills the corrected counters including cache writes", async (t) => {
  const { home, file, queuePath } = fixture(t, { variant: "antigravity", transcript: true });
  const cursors = {};
  const { files, rows } = await sync(home, queuePath, cursors);
  assert.deepEqual(files, [file]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].model, "claude-opus-4-6");
  assert.equal(rows[0].input_tokens, 100);
  assert.equal(rows[0].cached_input_tokens, 200);
  assert.equal(rows[0].cache_creation_input_tokens, 5);
  assert.equal(rows[0].output_tokens, 20);
  assert.equal(rows[0].reasoning_output_tokens, 10);
  assert.equal(rows[0].total_tokens, TOTAL);
  const saved = fs.readFileSync(queuePath, "utf8");
  await sync(home, queuePath, cursors);
  assert.equal(fs.readFileSync(queuePath, "utf8"), saved);
});

test("a copied turn with an already-billed response id is billed once, including after a resume", async (t) => {
  const { home, file, queuePath } = fixture(t, {
    variant: "antigravity",
    generations: [generation({ step: 0 }), generation({ step: 2 })],
  });
  writeTranscript(file, [1]);
  const cursors = {};
  assert.equal(sum((await sync(home, queuePath, cursors)).rows), TOTAL);
  // The copied planner response arrives in a later append.
  writeTranscript(file, [1, 3]);
  assert.equal(sum((await sync(home, queuePath, cursors)).rows), TOTAL);
  // A full re-walk of a fresh cursor agrees.
  const freshQueue = path.join(home, "fresh.jsonl");
  assert.equal(sum((await sync(home, freshQueue, {})).rows), TOTAL);
});

test("a db-only agy CLI conversation is discovered and billed once per response id", async (t) => {
  const { home, file, db, queuePath } = fixture(t);
  assert.equal(fs.existsSync(file), false);
  const cursors = {};
  const first = await sync(home, queuePath, cursors);
  assert.deepEqual(first.files, [file]);
  assert.equal(sum(first.rows), TOTAL);
  assert.equal(first.rows[0].cache_creation_input_tokens, 5);
  assert.equal(first.rows[0].model, "claude-opus-4-6");
  assert.equal(JSON.stringify(cursors.files).includes("response-a"), false);
  const saved = fs.readFileSync(queuePath, "utf8");
  await sync(home, queuePath, cursors);
  assert.equal(fs.readFileSync(queuePath, "utf8"), saved, "an unchanged database is not re-billed");

  insertGeneration(db, 1, generation()); // same response id: a copied record
  assert.equal(sum((await sync(home, queuePath, cursors)).rows), TOTAL);
  insertGeneration(db, 2, generation({ input: 1000, response: "response-b" }));
  assert.equal(sum((await sync(home, queuePath, cursors)).rows), TOTAL * 2 + 900);
});

test("a db-only cascade that later gains a transcript is never billed twice", async (t) => {
  const { home, file, queuePath } = fixture(t);
  const cursors = {};
  assert.equal(sum((await sync(home, queuePath, cursors)).rows), TOTAL);
  writeTranscript(file, [1]);
  const switched = await sync(home, queuePath, cursors);
  assert.deepEqual(switched.files, [file]);
  assert.equal(sum(switched.rows), TOTAL);
  fs.rmSync(path.dirname(path.dirname(path.dirname(file))), { recursive: true, force: true });
  assert.equal(sum((await sync(home, queuePath, cursors)).rows), TOTAL);
  assert.deepEqual(Object.keys(cursors.files), [file]);
});

test("a transcript cascade does not re-bill its database after the transcript disappears", async (t) => {
  const { home, file, queuePath } = fixture(t, { variant: "antigravity", transcript: true });
  const cursors = {};
  assert.equal(sum((await sync(home, queuePath, cursors)).rows), TOTAL);
  fs.unlinkSync(file);
  assert.equal(sum((await sync(home, queuePath, cursors)).rows), TOTAL);
});

function inflateHistory(cursors, queuePath) {
  // Recreate the previous extractor's totals: +1026 model-enum tokens per call.
  for (const bucket of Object.values(cursors.hourly.buckets)) {
    bucket.totals.input_tokens += 1026;
    bucket.totals.total_tokens += 1026;
    bucket.totals.billable_total_tokens += 1026;
  }
  const rows = latestRows(queuePath).map((row) => ({
    ...row, input_tokens: row.input_tokens + 1026, total_tokens: row.total_tokens + 1026,
  }));
  fs.writeFileSync(queuePath, [...rows, { source: "codex", model: "gpt-x", hour_start: AT, total_tokens: 7 }]
    .map((row) => JSON.stringify(row) + "\n").join(""));
}

test("the one-time rebuild corrects counted history without duplicating the next sync", async (t) => {
  const { home, queuePath } = fixture(t, { variant: "antigravity", transcript: true });
  const cursors = {};
  const { files } = await sync(home, queuePath, cursors);
  inflateHistory(cursors, queuePath);
  assert.equal(await rebuildAntigravity({ cursors, files, queuePath }), true);
  const rows = latestRows(queuePath);
  assert.equal(sum(rows.filter((row) => row.source === "antigravity")), TOTAL);
  assert.equal(sum(rows.filter((row) => row.source === "codex")), 7, "other sources are untouched");
  assert.equal(Object.values(cursors.hourly.buckets).reduce((total, b) => total + b.totals.total_tokens, 0), TOTAL);
  const saved = fs.readFileSync(queuePath, "utf8");
  await sync(home, queuePath, cursors);
  assert.equal(fs.readFileSync(queuePath, "utf8"), saved);
  assert.equal(await rebuildAntigravity({ cursors, files, queuePath }), false);
});

test("the rebuild keeps counted history when a parsed session is gone", async (t) => {
  const { home, file, queuePath } = fixture(t, { variant: "antigravity", transcript: true });
  const cursors = {};
  await sync(home, queuePath, cursors);
  inflateHistory(cursors, queuePath);
  fs.unlinkSync(file);
  const before = fs.readFileSync(queuePath, "utf8");
  const files = await listAntigravityTranscripts(path.join(home, ".gemini"));
  assert.equal(await rebuildAntigravity({ cursors, files, queuePath }), false);
  assert.equal(fs.readFileSync(queuePath, "utf8"), before);
  assert.equal(cursors.arAntigravityExtractor, undefined);
});

function snapshot(cursors, ...files) {
  return JSON.stringify([cursors, ...files.map((file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null))]);
}
function leftoverStages(queuePath) {
  return fs.readdirSync(path.dirname(queuePath)).filter((name) => name.startsWith(".antigravity-rebuild-"));
}

test("the rebuild never replaces database counters when the conversation database is gone", async (t) => {
  const { home, db, queuePath } = fixture(t, { variant: "antigravity", transcript: true });
  const cursors = {};
  const { files } = await sync(home, queuePath, cursors);
  assert.equal(Object.values(cursors.files)[0].usageSource, "sqlite");
  inflateHistory(cursors, queuePath);
  fs.unlinkSync(db);
  const before = snapshot(cursors, queuePath);
  assert.equal(await rebuildAntigravity({ cursors, files, queuePath }), false);
  assert.equal(snapshot(cursors, queuePath), before);
  assert.equal(cursors.arAntigravityExtractor, undefined);
});

test("the rebuild aborts without changes when a conversation database cannot be read", async (t) => {
  for (const variant of ["antigravity", "antigravity-cli"]) {
    const { home, db, queuePath } = fixture(t, { variant, transcript: variant === "antigravity" });
    const projectQueuePath = path.join(home, "project.queue.jsonl");
    const cursors = {};
    const files = await listAntigravityTranscripts(path.join(home, ".gemini"));
    await parseAntigravityIncremental({ sessionFiles: files, cursors, queuePath, projectQueuePath, source: "antigravity" });
    assert.equal(Object.values(cursors.files)[0].usageSource, variant === "antigravity" ? "sqlite" : "native");
    inflateHistory(cursors, queuePath);
    fs.writeFileSync(db, "not a database"); // present but unreadable
    const before = snapshot(cursors, queuePath, projectQueuePath);
    await assert.rejects(rebuildAntigravity({ cursors, files, queuePath, projectQueuePath }), /database is unavailable/);
    assert.equal(snapshot(cursors, queuePath, projectQueuePath), before, `${variant}: history is unchanged`);
    assert.equal(cursors.arAntigravityExtractor, undefined);
    assert.deepEqual(leftoverStages(queuePath), []);
  }
});

test("the rebuild leaves other sources' buckets, group markers and project history untouched", async (t) => {
  const { home, queuePath } = fixture(t, { variant: "antigravity", transcript: true });
  const projectQueuePath = path.join(home, "project.queue.jsonl");
  const cursors = {};
  const files = await listAntigravityTranscripts(path.join(home, ".gemini"));
  await parseAntigravityIncremental({ sessionFiles: files, cursors, queuePath, projectQueuePath, source: "antigravity" });
  inflateHistory(cursors, queuePath);
  const hour = "2026-11-13T08:00:00.000Z";
  const bucket = (n) => ({ totals: { input_tokens: n, total_tokens: n, billable_total_tokens: n }, queuedKey: `q${n}` });
  const others = {
    "codex|gpt-x|2026-11-13T08:00:00.000Z": bucket(7),
    "claude|claude-opus-4-6|2026-11-13T09:00:00.000Z": bucket(11),
  };
  Object.assign(cursors.hourly.buckets, others);
  cursors.hourly.groupQueued = { ...cursors.hourly.groupQueued, [`codex|${hour}`]: "q7", [`claude|${hour}`]: "q11", [`antigravity|${hour}`]: "stale" };
  const otherProjects = { [`github.com/acme/app|codex|${hour}`]: bucket(13), [`github.com/acme/app|claude|${hour}`]: bucket(17) };
  cursors.projectHourly.buckets = {
    ...cursors.projectHourly.buckets, ...otherProjects,
    [`github.com/acme/app|antigravity|${hour}`]: bucket(1026),
  };
  cursors.projectHourly.projects = { ...cursors.projectHourly.projects, "github.com/acme/app": { project_ref: "https://github.com/acme/app" } };
  const projectRows = [
    { project_key: "github.com/acme/app", source: "codex", model: "gpt-x", hour_start: hour, total_tokens: 13 },
    { project_key: "github.com/acme/app", source: "claude", model: "claude-opus-4-6", hour_start: hour, total_tokens: 17 },
  ];
  fs.writeFileSync(projectQueuePath, [...projectRows,
    { project_key: "github.com/acme/app", source: "antigravity", model: "claude-opus-4-6", hour_start: hour, total_tokens: 1026 }]
    .map((row) => JSON.stringify(row) + "\n").join(""));
  const otherRows = latestRows(queuePath).filter((row) => row.source !== "antigravity");
  const extraCursor = { inode: 1, size: 2, mtimeMs: 3 };
  cursors.files["/elsewhere/.codex/sessions/rollout.jsonl"] = extraCursor;

  assert.equal(await rebuildAntigravity({ cursors, files, queuePath, projectQueuePath }), true);
  for (const [key, value] of Object.entries(others)) assert.equal(JSON.stringify(cursors.hourly.buckets[key]), JSON.stringify(value));
  assert.equal(Object.values(cursors.hourly.buckets).reduce((total, b) => total + b.totals.total_tokens, 0), TOTAL + 18);
  assert.equal(cursors.hourly.groupQueued[`codex|${hour}`], "q7");
  assert.equal(cursors.hourly.groupQueued[`claude|${hour}`], "q11");
  assert.notEqual(cursors.hourly.groupQueued[`antigravity|${hour}`], "stale");
  for (const [key, value] of Object.entries(otherProjects)) assert.equal(JSON.stringify(cursors.projectHourly.buckets[key]), JSON.stringify(value));
  assert.equal(cursors.projectHourly.buckets[`github.com/acme/app|antigravity|${hour}`], undefined);
  assert.deepEqual(cursors.projectHourly.projects["github.com/acme/app"], { project_ref: "https://github.com/acme/app" });
  assert.deepEqual(latestRows(projectQueuePath).filter((row) => row.source !== "antigravity"), projectRows);
  assert.equal(sum(latestRows(projectQueuePath).filter((row) => row.source === "antigravity" && row.project_key === "github.com/acme/app")), 0);
  assert.deepEqual(latestRows(queuePath).filter((row) => row.source !== "antigravity"), otherRows);
  assert.equal(sum(latestRows(queuePath).filter((row) => row.source === "antigravity")), TOTAL);
  assert.equal(cursors.files["/elsewhere/.codex/sessions/rollout.jsonl"], extraCursor);
  assert.deepEqual(leftoverStages(queuePath), []);
});
