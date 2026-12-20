import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { resolveRuntimeAppPath, resolveRuntimeConfigDir } from "../runtime/app-paths";

// Live agent sessions for the tray island. Sources are read-only:
// - Claude Code keeps a registry of running processes at <config>/sessions/<pid>.json
//   (status busy / waiting / idle, the Desktop host session id for deep links);
// - Claude Desktop's session index tells whether a finished turn was seen;
// - Codex has no registry, so recent rollouts are read from the tail
//   (task_started / task_complete) and titled from session_index.jsonl.
// Nothing here writes to agent homes or installs hooks.

export type LiveSessionState = "waiting" | "done" | "running";
export type LiveSessionApp = "claude-desktop" | "codex-desktop" | "terminal";

export interface LiveSession {
  key: string;
  agent: "claude-code" | "codex";
  app: LiveSessionApp;
  state: LiveSessionState;
  title: string;
  project: string;
  since: number;
  waitingFor?: string;
  profileId?: string;
}

export type LiveSessionTarget =
  | { kind: "url"; url: string }
  | { kind: "process"; pid: number }
  | { kind: "file"; path: string };

export interface LiveSessionScan {
  sessions: LiveSession[];
  idle: number;
  // Sessions that needed attention but fell past the limit.
  more: number;
  targets: Map<string, LiveSessionTarget>;
}

export interface LiveSessionScanOptions {
  now?: number;
  home?: string;
  configDir?: string;
  env?: NodeJS.ProcessEnv;
  isAlive?: (pid: number) => boolean;
  limit?: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MINUTE = 60_000;
// A finished turn stays listed this long unless Desktop shows it was viewed.
const DONE_WINDOW = 15 * MINUTE;
const DESKTOP_UNREAD_WINDOW = 3 * 60 * MINUTE;
// Codex rollouts gain token_count lines while a task runs; a task_started
// with no write for this long belongs to a process that went away.
const CODEX_STALE = 30 * MINUTE;
const CODEX_RECENT = 6 * 60 * MINUTE;
const TAIL_BYTES = 256 * 1024;
const STATE_ORDER: Record<LiveSessionState, number> = { waiting: 0, done: 1, running: 2 };

export async function scanLiveSessions(options: LiveSessionScanOptions = {}): Promise<LiveSessionScan> {
  const now = options.now ?? Date.now();
  const home = options.home ?? resolveRuntimeAppPath("home");
  const configDir = options.configDir ?? resolveRuntimeConfigDir();
  const env = options.env ?? process.env;
  const isAlive = options.isAlive ?? processAlive;
  const sessions: LiveSession[] = [];
  const targets = new Map<string, LiveSessionTarget>();
  let idle = 0;
  const add = (session: LiveSession | undefined, target: LiveSessionTarget) => {
    if (!session) {
      idle += 1;
      return;
    }
    sessions.push(session);
    targets.set(session.key, target);
  };

  const desktop = new DesktopIndex(home);
  for (const entry of await claudeRegistry(home, configDir, env, isAlive)) {
    const record = entry.hostSessionId ? await desktop.record(entry.hostSessionId) : undefined;
    const live = claudeLiveSession(entry, record, now);
    const stem = entry.hostSessionId?.replace(/^local_/, "");
    const target: LiveSessionTarget = entry.desktop && stem && UUID.test(stem)
      ? { kind: "url", url: `claude://resume?session=${stem}` }
      : { kind: "process", pid: entry.pid };
    add(live, target);
  }
  for (const rollout of await codexRollouts(home, configDir, env, now)) {
    const live = codexLiveSession(rollout, now);
    const target: LiveSessionTarget = rollout.desktop && UUID.test(rollout.id)
      ? { kind: "url", url: `codex://threads/${rollout.id}` }
      : { kind: "file", path: rollout.file };
    add(live, target);
  }

  sessions.sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || b.since - a.since);
  const limit = options.limit ?? 8;
  const dropped = sessions.splice(limit);
  for (const session of dropped) targets.delete(session.key);
  return { sessions, idle, more: dropped.length, targets };
}

// --- Claude Code -----------------------------------------------------------

export interface ClaudeRegistryEntry {
  pid: number;
  sessionId: string;
  cwd: string;
  name?: string;
  status?: string;
  waitingFor?: string;
  since: number;
  desktop: boolean;
  hostSessionId?: string;
  profileId?: string;
}

function claudeConfigDirs(home: string, configDir: string, env: NodeJS.ProcessEnv): Promise<string[]> {
  const dirs = new Set<string>([path.join(home, ".claude")]);
  if (env.CLAUDE_CONFIG_DIR) dirs.add(path.resolve(env.CLAUDE_CONFIG_DIR));
  return (async () => {
    for (const profile of await listDir(path.join(configDir, "profiles"))) dirs.add(path.join(configDir, "profiles", profile, "claude"));
    // Claude Desktop runs its embedded Claude Code from <data dir>/code; the
    // data dir name varies by build (Claude, ClaudeNetwork, ClaudeBoss…).
    const support = path.join(home, "Library", "Application Support");
    for (const name of await listDir(support)) if (name.startsWith("Claude")) dirs.add(path.join(support, name, "code"));
    return [...dirs];
  })();
}

async function claudeRegistry(home: string, configDir: string, env: NodeJS.ProcessEnv, isAlive: (pid: number) => boolean): Promise<ClaudeRegistryEntry[]> {
  const bySession = new Map<string, ClaudeRegistryEntry & { updatedAt: number }>();
  for (const dir of await claudeConfigDirs(home, configDir, env)) {
    const registry = path.join(dir, "sessions");
    for (const file of await listDir(registry)) {
      if (!/^\d+\.json$/.test(file)) continue;
      const value = await readJson(path.join(registry, file), 64 * 1024);
      if (!value) continue;
      const pid = value.pid;
      const sessionId = value.sessionId;
      if (!Number.isInteger(pid) || pid <= 0 || typeof sessionId !== "string" || !sessionId) continue;
      if (value.spare === true || (value.kind !== undefined && value.kind !== "interactive")) continue;
      if (!isAlive(pid)) continue;
      const updatedAt = numberOr(value.updatedAt, 0);
      const previous = bySession.get(sessionId);
      if (previous && previous.updatedAt >= updatedAt) continue;
      const host = typeof value.hostSessionId === "string" ? value.hostSessionId : undefined;
      bySession.set(sessionId, {
        pid,
        sessionId,
        cwd: typeof value.cwd === "string" ? value.cwd : "",
        name: typeof value.name === "string" && value.name.trim() ? value.name.trim() : undefined,
        status: typeof value.status === "string" ? value.status : undefined,
        waitingFor: typeof value.waitingFor === "string" ? value.waitingFor : undefined,
        since: numberOr(value.statusUpdatedAt, numberOr(value.updatedAt, numberOr(value.startedAt, 0))),
        desktop: value.entrypoint === "claude-desktop",
        hostSessionId: host,
        profileId: profileIdFor(dir, configDir),
        updatedAt,
      });
    }
  }
  return [...bySession.values()];
}

export interface DesktopRecord {
  title?: string;
  lastTurnEdgeAt?: number;
  lastFocusedAt?: number;
  isArchived?: boolean;
}

const desktopRecordCache = new Map<string, { mtimeMs: number; size: number; record: DesktopRecord }>();

// Claude Desktop's per-session index: <data dir>[/desktop]/claude-code-sessions/<acct>/<org>/local_<uuid>.json
class DesktopIndex {
  private dirs?: Promise<string[]>;
  constructor(private readonly home: string) {}
  private orgDirs(): Promise<string[]> {
    this.dirs ??= (async () => {
      const support = path.join(this.home, "Library", "Application Support");
      const out: string[] = [];
      for (const name of await listDir(support)) {
        if (!name.startsWith("Claude")) continue;
        for (const root of [path.join(support, name, "claude-code-sessions"), path.join(support, name, "desktop", "claude-code-sessions")]) {
          for (const account of await listDir(root)) for (const org of await listDir(path.join(root, account))) out.push(path.join(root, account, org));
        }
      }
      return out;
    })();
    return this.dirs;
  }
  async record(hostSessionId: string): Promise<DesktopRecord | undefined> {
    if (!/^local_[0-9a-f-]{36}$/i.test(hostSessionId)) return undefined;
    for (const dir of await this.orgDirs()) {
      const file = path.join(dir, `${hostSessionId}.json`);
      const stat = await fs.stat(file).catch(() => undefined);
      if (!stat?.isFile()) continue;
      // Records run to hundreds of KB; parse again only after Desktop rewrites one.
      const cached = desktopRecordCache.get(file);
      if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached.record;
      const value = await readJson(file, 8 * 1024 * 1024);
      if (!value) continue;
      const record: DesktopRecord = {
        title: typeof value.title === "string" && value.title.trim() ? value.title.trim() : undefined,
        lastTurnEdgeAt: typeof value.lastTurnEdgeAt === "number" ? value.lastTurnEdgeAt : undefined,
        lastFocusedAt: typeof value.lastFocusedAt === "number" ? value.lastFocusedAt : undefined,
        isArchived: value.isArchived === true,
      };
      if (desktopRecordCache.size > 256) desktopRecordCache.clear();
      desktopRecordCache.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, record });
      return record;
    }
    return undefined;
  }
}

export function claudeLiveSession(entry: ClaudeRegistryEntry, record: DesktopRecord | undefined, now: number): LiveSession | undefined {
  if (record?.isArchived) return undefined;
  let state: LiveSessionState | undefined;
  let since = entry.since;
  if (entry.status === "waiting") state = "waiting";
  else if (entry.status === "busy") state = "running";
  else if (record?.lastTurnEdgeAt !== undefined) {
    const edge = record.lastTurnEdgeAt;
    if (edge > (record.lastFocusedAt ?? 0) && now - edge < DESKTOP_UNREAD_WINDOW) {
      state = "done";
      since = edge;
    }
  } else if (entry.status === "idle" && since > 0 && now - since < DONE_WINDOW) state = "done";
  if (!state) return undefined;
  return {
    key: `claude-code:${entry.sessionId}`,
    agent: "claude-code",
    app: entry.desktop ? "claude-desktop" : "terminal",
    state,
    title: record?.title ?? entry.name ?? projectName(entry.cwd),
    project: projectName(entry.cwd),
    since,
    ...(state === "waiting" && entry.waitingFor ? { waitingFor: entry.waitingFor } : {}),
    ...(entry.profileId ? { profileId: entry.profileId } : {}),
  };
}

// --- Codex -----------------------------------------------------------------

export interface CodexRollout {
  file: string;
  id: string;
  cwd: string;
  desktop: boolean;
  title?: string;
  mtime: number;
  last?: { type: "task_started" | "task_complete" | "turn_aborted"; at: number };
  profileId?: string;
}

async function codexRollouts(home: string, configDir: string, env: NodeJS.ProcessEnv, now: number): Promise<CodexRollout[]> {
  const homes = new Set<string>([env.CODEX_HOME ? path.resolve(env.CODEX_HOME) : path.join(home, ".codex")]);
  for (const profile of await listDir(path.join(configDir, "profiles"))) homes.add(path.join(configDir, "profiles", profile, "codex"));
  const out: CodexRollout[] = [];
  for (const codexHome of homes) {
    const files: { file: string; mtime: number }[] = [];
    // Rollouts live under sessions/YYYY/MM/DD by local date; a session that
    // started before midnight keeps writing into yesterday's directory.
    for (const day of [0, 1].map((offset) => new Date(now - offset * 24 * 60 * MINUTE))) {
      const dir = path.join(codexHome, "sessions", String(day.getFullYear()), pad(day.getMonth() + 1), pad(day.getDate()));
      for (const name of await listDir(dir)) {
        if (!name.startsWith("rollout-") || !name.endsWith(".jsonl")) continue;
        const file = path.join(dir, name);
        const stat = await fs.stat(file).catch(() => undefined);
        if (stat && now - stat.mtimeMs < CODEX_RECENT) files.push({ file, mtime: stat.mtimeMs });
      }
    }
    if (files.length === 0) continue;
    const titles = await codexTitles(codexHome);
    const profileId = profileIdFor(codexHome, configDir);
    for (const { file, mtime } of files) {
      const meta = await codexMeta(file);
      if (!meta) continue;
      out.push({ file, mtime, ...meta, title: titles.get(meta.id), last: await codexLastTaskEvent(file), ...(profileId ? { profileId } : {}) });
    }
  }
  return out;
}

export function codexLiveSession(rollout: CodexRollout, now: number): LiveSession | undefined {
  const last = rollout.last;
  if (!last) return undefined;
  let state: LiveSessionState | undefined;
  if (last.type === "task_started" && now - rollout.mtime < CODEX_STALE) state = "running";
  else if (last.type === "task_complete" && now - last.at < DONE_WINDOW) state = "done";
  if (!state) return undefined;
  return {
    key: `codex:${rollout.id}`,
    agent: "codex",
    app: rollout.desktop ? "codex-desktop" : "terminal",
    state,
    title: rollout.title ?? projectName(rollout.cwd),
    project: projectName(rollout.cwd),
    since: last.at,
    ...(rollout.profileId ? { profileId: rollout.profileId } : {}),
  };
}

const metaCache = new Map<string, { id: string; cwd: string; desktop: boolean }>();
async function codexMeta(file: string): Promise<{ id: string; cwd: string; desktop: boolean } | undefined> {
  const cached = metaCache.get(file);
  if (cached) return cached;
  const head = await readSlice(file, 0, 64 * 1024);
  const line = head?.split("\n", 1)[0];
  if (!line) return undefined;
  try {
    const parsed = JSON.parse(line);
    const payload = parsed?.payload;
    if (parsed?.type !== "session_meta" || typeof payload?.id !== "string") return undefined;
    const meta = { id: payload.id, cwd: typeof payload.cwd === "string" ? payload.cwd : "", desktop: payload.originator === "Codex Desktop" };
    if (metaCache.size > 512) metaCache.clear();
    metaCache.set(file, meta);
    return meta;
  } catch {
    // The first line is still being written or exceeds the read window.
    return undefined;
  }
}

async function codexLastTaskEvent(file: string): Promise<CodexRollout["last"]> {
  const tail = await readTail(file, TAIL_BYTES);
  if (!tail) return undefined;
  const lines = tail.split("\n");
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index];
    if (!line.includes("\"event_msg\"")) continue;
    const match = /"type":"(task_started|task_complete|turn_aborted)"/.exec(line);
    if (!match) continue;
    let at = 0;
    try {
      at = Date.parse(JSON.parse(line).timestamp) || 0;
    } catch {
      // A partial first line in the tail window; keep scanning backwards.
      continue;
    }
    return { type: match[1] as "task_started" | "task_complete" | "turn_aborted", at };
  }
  return undefined;
}

async function codexTitles(codexHome: string): Promise<Map<string, string>> {
  const titles = new Map<string, string>();
  const tail = await readTail(path.join(codexHome, "session_index.jsonl"), 512 * 1024);
  for (const line of tail?.split("\n") ?? []) {
    if (!line.startsWith("{")) continue;
    try {
      const value = JSON.parse(line);
      if (typeof value.id === "string" && typeof value.thread_name === "string" && value.thread_name.trim()) titles.set(value.id, value.thread_name.trim());
    } catch {
      // Skip a line cut by the tail window.
    }
  }
  return titles;
}

// --- Opening a session -------------------------------------------------------

export type LiveSessionOpenResult = { ok: true } | { ok: false; reason: string };

// Brings the session forward: deep links for the Desktop apps, otherwise the
// terminal window that hosts the agent process. Never starts a new session.
export async function openLiveSessionTarget(target: LiveSessionTarget): Promise<LiveSessionOpenResult> {
  if (process.platform !== "darwin") return { ok: false, reason: "unsupported" };
  if (target.kind === "url") {
    if (!/^(claude:\/\/resume\?session=|codex:\/\/threads\/)[0-9a-f-]{36}$/i.test(target.url)) return { ok: false, reason: "invalid" };
    await run("open", [target.url]);
    return { ok: true };
  }
  const pid = target.kind === "process" ? target.pid : await processHoldingFile(target.path);
  if (!pid) return { ok: false, reason: "not-running" };
  const host = await hostingApp(pid);
  if (!host) return { ok: false, reason: "no-terminal" };
  const tty = (await run("ps", ["-o", "tty=", "-p", String(pid)]).catch(() => "")).trim();
  const device = /^ttys\d+$/.test(tty) ? `/dev/${tty}` : undefined;
  const bundle = path.basename(host);
  if (device && bundle === "Terminal.app") {
    await run("osascript", ["-e", `tell application "Terminal"
  repeat with w in windows
    repeat with t in tabs of w
      if tty of t is "${device}" then
        set selected of t to true
        set index of w to 1
      end if
    end repeat
  end repeat
  activate
end tell`]).catch(() => undefined);
    return { ok: true };
  }
  if (device && (bundle === "iTerm.app" || bundle === "iTerm2.app")) {
    await run("osascript", ["-e", `tell application "iTerm2"
  repeat with w in windows
    repeat with t in tabs of w
      repeat with s in sessions of t
        if tty of s is "${device}" then
          select w
          select t
          select s
        end if
      end repeat
    end repeat
  end repeat
  activate
end tell`]).catch(() => undefined);
    return { ok: true };
  }
  await run("open", ["-a", host]);
  return { ok: true };
}

async function processHoldingFile(file: string): Promise<number | undefined> {
  const output = await run("lsof", ["-t", "--", file]).catch(() => "");
  const pid = output.split("\n").map((line) => Number(line.trim())).find((value) => Number.isInteger(value) && value > 0);
  return pid;
}

// Walks up the process tree to the first ancestor that runs from an app bundle.
async function hostingApp(pid: number): Promise<string | undefined> {
  let current = pid;
  for (let depth = 0; depth < 24 && current > 1; depth += 1) {
    const line = (await run("ps", ["-o", "ppid=,comm=", "-p", String(current)]).catch(() => "")).trim();
    const match = /^(\d+)\s+(.+)$/.exec(line);
    if (!match) return undefined;
    const bundle = /^(.*?\.app)\/Contents\/MacOS\//.exec(match[2]);
    if (bundle && depth > 0) return bundle[1];
    current = Number(match[1]);
  }
  return undefined;
}

// --- helpers -----------------------------------------------------------------

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function profileIdFor(dir: string, configDir: string): string | undefined {
  const relative = path.relative(path.join(configDir, "profiles"), dir);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) return undefined;
  return relative.split(path.sep)[0];
}

function projectName(cwd: string): string {
  return cwd ? path.basename(cwd) : "";
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

async function listDir(dir: string): Promise<string[]> {
  return fs.readdir(dir).catch(() => []);
}

async function readJson(file: string, maxBytes: number): Promise<any | undefined> {
  try {
    const stat = await fs.stat(file);
    if (!stat.isFile() || stat.size > maxBytes) return undefined;
    const value = JSON.parse(await fs.readFile(file, "utf8"));
    return value && typeof value === "object" && !Array.isArray(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

async function readSlice(file: string, start: number, length: number): Promise<string | undefined> {
  const handle = await fs.open(file, "r").catch(() => undefined);
  if (!handle) return undefined;
  try {
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, start);
    return buffer.subarray(0, bytesRead).toString("utf8");
  } finally {
    await handle.close();
  }
}

async function readTail(file: string, length: number): Promise<string | undefined> {
  const stat = await fs.stat(file).catch(() => undefined);
  if (!stat?.isFile()) return undefined;
  const start = Math.max(0, stat.size - length);
  return readSlice(file, start, Math.min(length, stat.size));
}

function run(command: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(command, args, { timeout: 5000, maxBuffer: 1024 * 1024 }, (error, stdout) => (error ? reject(error) : resolve(String(stdout))));
  });
}
