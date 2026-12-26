# AgentRouter session core

AgentRouter-owned MIT fork of the parsing, indexing and platform services originally
implemented by iAmCorey/Wake 0.9.2, commit 28098309788710ce3c8e83418a87e193b965551a.
Original copyright is retained in LICENSE. This is maintained in this repository:
no Wake package, application, git dependency, build directory or database is required.

The default index is ~/.agentrouter/sessions/index.sqlite. AR_SESSION_INDEX overrides
it for deployments/tests. AR_SESSION_HOME selects a fixture home for adapters. No
migration from Wake or vibex runs. Managed AgentRouter profile roots join the same
adapter roster as local directories. The index contains session/search metadata;
usage billing and the existing ai-memory knowledge database remain separate domains.

## CLI and MCP

The read-only query commands share the same index and parser with the UI:

- agentrouter-session-cli sessions --project "$PWD"
- agentrouter-session-cli search "useEffect("
- agentrouter-session-cli show KEY
- agentrouter-session-cli projects
- agentrouter-session-cli memories
- agentrouter-session-cli context
- agentrouter-session-cli setup
- agentrouter-session-cli index
- agentrouter-session-cli refresh

Index/refresh update only AgentRouter's index. Queries do not modify agent data.
agentrouter-session-mcp serves the same query tools over stdio:
ar_session_search, ar_session_list, ar_session_read, ar_session_projects, and
ar_session_memories. New references use agentrouter://session/<key>#<seq> and
agentrouter://memory/<key>. Historical wake_* tool names stay out of the full-text
index, and historical wake:// references still open. The session page is search
and reading. SSH, cleanup, activity, and the memory-file browser stay out of that
page; the native implementations remain. The bundled integration plugin supplies
MCP and an optional SessionStart hook; installing it is explicit, not a side
effect of opening the session view. AR_SESSION_ON_REQUEST=1 suppresses automatic
history context. AR_SESSION_BIN_DIR selects the runtime.

## Verification

cargo test --manifest-path native/session-core/Cargo.toml
node --test tests/collector/session-workspace.test.cjs

Deletion is split into reviewed server-owned batches and execution, revalidates
file ownership and timestamps, and uses the OS Trash. Remote synchronization is
only run against an explicitly configured host and only reads whitelisted sources.

## November 2026 upstream backports

Reviewed Wake 0.10.2 (`3aabdc1d5ff903b4ef4de4e7fc21cfb39b52484c`), and adapted:

- `aba10d5`: two-character CJK full-text search, incremental backfill and safe
  fallback while the auxiliary index is unavailable.
- `6bd9757`: Claude-generated titles, including inherited titles on branches.
- `8c8cfcf`: MiMo native sessions, subagent lanes, imported-history folding and
  system-session filtering. AgentRouter retains `AgentId::Mimo`, legacy database
  schemas and the `MIMO_HOME`/`MIMO_DB` roots alongside official MiMo discovery.

CJK indexing has its own version and transactionally follows message updates and
deletions. No upstream application or database dependency is introduced.

## December 2026 upstream backports

Reviewed Wake 0.10.5 (`e978dde19dc9bd8807ee212c9d5ed55f4d3b73b7`), and adapted:

- `684235c` (0.10.4): a leading `<system-reminder>` status note in front of a
  person's message (the Claude desktop app's Code tab, Qoder) is split into its
  own Meta message; the question stays text, searchable and usable as a title.
  Only rows written by a person (`turnOrigin` / `origin.kind` absent or `human`)
  are split. The transcript-view Meta card and CodeBuddy changes are not ported.
- `15de74d` (0.10.4): `[Request interrupted by user…]` lines are injected content.
- `568016a` (0.10.5): the copy fallback for other apps' SQLite databases uses a
  new per-process folder created with mode 0700 and never reuses an existing one.
  AgentRouter names it `agentrouter-<tag>-<pid>-<n>`.
- `70bc03d` (0.10.3): PowerShell quoting doubles the curly single quotes as well;
  Codex sessions from a Codex folder other than `~/.codex` resume with that
  folder's `CODEX_HOME` (`AgentAdapter::resume_env`), in POSIX, Command Prompt and
  PowerShell forms, and are not offered to Claude Desktop or Codex Desktop.
  `resume_targets` / `resume_target` take the adapter roster and skip subagent
  transcripts. AgentRouter keeps PowerShell construction in the
  platform-independent `services/terminal/powershell.rs` so it is tested on every
  platform, like `cmd.rs`. Managed profile Codex homes
  (`profiles/<p>/codex`) get the same `CODEX_HOME`; the resume does not run the
  profile launcher's extra environment or middleware.

The parsing format is `ar-18` (`ar-17` was the November backport), triggering one
derived-index reparse.

The opt-in `upstream_real_data` test accepts only an explicitly supplied disposable
snapshot path containing `upstream-audit`; it is ignored in ordinary test runs.

Reviewed Wake 0.11.7 (`eebd3cd`), and adapted: Claude Code usage counted once per
message id (`28f9e15`), OpenCode replies from `session_part` (`279213e`) and
Antigravity `transcript_full.jsonl` ahead of the truncated copy (`72d0046`).
AgentRouter keeps its token definition (cache reads excluded for Claude Code and
OpenCode). Existing sessions are parsed again once (`FTS_FORMAT` ar-19).
