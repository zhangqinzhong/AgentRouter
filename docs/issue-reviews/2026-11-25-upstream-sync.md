# 2026-11-25 upstream integration

Baseline: AgentRouter `1f7fe64ba` (1.14.0-rc.1), integrated on `main`.

## Scope and provenance

| Upstream | Reviewed revision | Integrated changes |
| --- | --- | --- |
| Claude Code Router | v3.1.6 (`v3.1.5..v3.1.6`) | Signed Node resolution for the current ChatGPT.app layout (`e1f912cf`); native image generation in Codex profiles (`018941b1`) |
| TokenTracker | v1.5.25–v1.5.27, `432156a1` | qwen4-max, Claude Mythos 5.2 and Gemini 4 Neon rates; Batch/Flex and unpinned Mythos aliases stay unpriced; provider-qualified LiteLLM exact lookups; free Grok Build rows at zero; Antigravity 2.34 limits |
| ai-memory | v3.6.2, `45a97cf8` | Complete pinned source archive, five runtime asset SHA-256 pins, supervisor version and provenance |
| CliRelay | v0.6.4–v0.6.5 | Reviewed, not integrated (see below) |

## AgentRouter adaptations

- The current ChatGPT.app puts the Codex CLI under `Resources/codex-cli/` while
  `cua_node` stays in `Resources/`. The middleware looked next to the CLI only,
  so on this layout it launched the CLI without the signed Node supervisor.
- Native image generation uses AgentRouter names: marker value
  `ar-native-image-generation`, `AR_CODEX_NATIVE_IMAGE_GENERATION`, and the
  `ar-codex-grok-image-compatibility` provider hook. The marker header is
  removed before any upstream call. Upstream's Codex identity-isolation
  variables in the same launcher block are not carried, since that feature was
  not adopted.
- The model selector's default option, accessible label and unavailable state
  are applied to AgentRouter's shared popover and `Button`, with semantic text
  tokens.
- Upstream's wire test lives in a file AgentRouter does not carry; it is ported
  as `codex-native-image-wire.test.mjs` and runs against the bundled gateway.
- TokenTracker pricing is merged by hunk. The refetch of the LiteLLM table on
  every unpriced lookup is left out: AgentRouter always sees custom model ids
  without public prices, which would refetch about once a minute. The existing
  daily refresh stays.

## Reviewed items that are not integrated

- CCR provider usage inside Codex desktop (`de0aaa8c`): it depends on the
  plain-HTTP net responder that AgentRouter does not use.
- TokenTracker source-recorded cost provenance (v1.5.27): it serves the cloud
  upload and dashboard; DeepAI Code source: not installed here.
- CliRelay v0.6.4–v0.6.5: cluster monitoring, DNS failover, access freezes and
  Codex incremental WebSocket uploads are server features of CliRelay; its
  translator performance fixes apply to its own translators, not to the bundled
  gateway.

## Upgrade note for ai-memory

3.6.2 adds migrations V113–V115 (trust class, Arabic/CJK reindex, workspace
grants). A copy of a live 3.5.0 store migrated with page, observation and
session counts unchanged and `quick_check` ok. Back up `~/.agentrouter/ai-memory`
before installing.

## 2026-11-27 follow-up (1.14.0-rc.3)

- TokenTracker v1.5.28–v1.5.34: GPT-6.2 Healthcare, `qwen4-max-preview` and
  `grok-4.7-latest` rates (#1179) are integrated. The Claude cli/sdk-cli dedup
  (#1167) was checked against the local Claude stores: none of 61,152 messages
  carries two request ids, so it is not ported. The Codex session-cache and
  legacy-bucket fixes (#1175, #1130) repair code paths AgentRouter does not
  have; Cloudflare backends, T3 Code quotas and platform app fixes do not apply.
- ai-memory v3.6.4 (`e1abfd71`): no new migrations; duplicate consolidation
  after empty resumes and consolidation pause on provider billing exhaustion.
- CCR and CliRelay: no releases since the previous review.
- The memory runtime is not connected to the Claude desktop Code tab, at the
  user's request.

## 2026-12-12 follow-up (1.14.0-rc.4)

- TokenTracker v1.5.35–v1.5.44: Antigravity serving-arm and `minimal` variants,
  free `gpt-oss-120b` (#1236) and MiniMax M4 / M3.1 Flash rates (#1237) are
  integrated. LiteLLM exact rates for provider-qualified ids stay ahead of the
  new Flash guard and contained curated keys. The quota rewrite onto
  `agy usage --json` is not ported: it would replace the remote/local family
  merge, and `agy` only reaches the network through a shell proxy wrapper.
  Recorded-token Antigravity billing, Ollama/MLX collectors and pi routed
  pricing are not taken.
- ai-memory v3.7.4 (`6f5757ca`): migrations V116–V118. A copy of the live V115
  store migrated with `quick_check` ok. Runtime refresh now also recognizes
  `$HOME`-relative and JSON-escaped hook paths, which ai-memory 3.5+ writes.
- CCR: no changes since v3.1.6. CliRelay v0.7.0: server features only; its
  Codex refresh-token rotation handling is noted for a later review.
- The local memory runtime is turned off on this machine and its client
  integrations removed, at the user's request; the code path is unchanged.

## 2026-12-19 follow-up (1.14.0-rc.6)

Each upstream change since the previous review was classified against the
AgentRouter code, and every proposed port was checked by a second reviewer
before implementation; each implementation was reviewed again before merge.

- Electron 42.11.18 is end of life (no release after 2026-10-21) and misses
  the Chromium/V8 security backports shipped on 43–45. The desktop runtime moves
  to Electron 45.8.2 (Chromium 156, Node 24.24), better-sqlite3 13.2 (Node-API
  prebuilds) and electron-builder 26.18. Login items no longer pass the removed
  `openAsHidden`, clipboard writes await the Promise API, and the plugin folder
  picker remembers its last parent. Sandboxed preloads are guarded at build
  time. The macOS floor becomes 13, below the tray's existing 14.
- TokenTracker v1.5.45–v1.5.62: Antigravity native usage fields (#1121; model
  enum no longer billed, thinking/visible output swapped back, cache writes,
  response-id dedup, database-only agy CLI conversations) with a one-time
  Antigravity history rebuild that fails closed; Codex quota cache bound to the
  ChatGPT account (`372168df`, `aa3ef598`); Grok Build 2.0 `cursor::session`
  quota (#1246); session-browser row reuse on title-index or ctime-only changes
  (#1315); tray polling paused while the display sleeps or the screen is locked
  (`62a5d503`); GPT-6.3 Astra/Healthcare, GPT-6.1 Terra and GPT-6 Luna
  Healthcare, MiniMax-M4-Highspeed rates and the gpt-oss-120b alias bound
  (#1267, #1273, #1286, `fe25bd12`). The long-context premium now also covers
  GPT-6.1 Terra and GPT-6.2 Astra/Sol, which earlier refreshes left out.
- Wake v0.10.3–v0.10.5 (`e978dde1`): questions behind a leading system-reminder
  note (Claude desktop Code tab, Qoder) are kept, interrupt markers are
  injected content, copied app databases live in a fresh 0700 folder,
  PowerShell quoting covers curly quotes, and Codex sessions from managed
  profile or extra homes resume with `CODEX_HOME` (not through the profile
  launcher).
- ai-memory v3.7.5 (`ac164bc1`): no migrations; secret scrubbing, CJK/NEAR
  search and bounded downloads.
- CliRelay main after v0.7.0: the Codex OAuth refresh no longer resends a
  rejected refresh token, deduplicates concurrent refreshes, omits `scope` like
  the official client and reports a re-login. The shipped gateway bundle
  (`@the-next-ai/ai-gateway` 1.0.21) is patched at build time and the build
  fails if the patch targets move.
- cc-switch v4.0.40–v4.0.58: its vendored components were deleted or restyled
  upstream and are kept as AgentRouter's own. Its release notes exposed an
  AgentRouter bug: ending a Codex takeover replaced the whole `config.toml` with
  the pre-takeover snapshot. Only AgentRouter-owned keys and its provider table
  are now reverted; trust levels, MCP servers and other edits stay.
- CCR: documentation only since v3.1.6.

Not integrated, pending a decision: sharing rotated Codex tokens with
`~/.codex/auth.json`; keeping a dormant provider table so sessions created
during a takeover resume after it ends; waiting for ai-memory 3.7.6; moving the
MiMo hook token off argv; new Wake sources (Qoder IDE, Qwen Work, Doubao Work,
Alma, Droid), session links and origin badges; new TokenTracker quota
providers. The gateway's own Grok OAuth reader (`agents/local-providers/grok.ts`)
does not yet recognise `cursor::session` logins.

## 2026-12-26 follow-up

- TokenTracker v1.5.63-v1.5.70: new model rates; see the collector NOTICE. The
  price list was loaded once per process, so an app left open kept old prices;
  it now refreshes daily. Antigravity fork billing (`4106eed`) is not ported:
  none of 2,404 generations in 42 local conversations is shared.
- Wake v0.11.0-v0.11.7: Claude Code token totals, OpenCode `session_part` and
  Antigravity full transcripts. Checked on copies of local sessions. Kiro 3,
  Finch, year in review and the cleanup notice are not taken.
- cc-switch v4.0.59-v4.0.62: Codex 0.169 compacts locally for third-party
  providers with `tools: []` and `tool_choice: "auto"`, which strict upstreams
  reject; both fields are now omitted. Tools wrapped in a `functions` namespace
  are not handled by the apply_patch bridge, but Codex 0.169 does not send them
  with AgentRouter's model catalog (captured against a local mock), so nothing
  changed there.
- ai-memory v3.7.6-v3.8.2: migrations V119-V129; deferred, the local runtime is
  off.
- CliRelay v0.7.1-v0.7.4: server features.
- CCR: no release. Its unreleased `4.0.0` branch replaces
  `@the-next-ai/ai-gateway` with a Rust gateway built on RestAI. AgentRouter
  stays on 1.0.21 until 4.0 ships.
- Electron, better-sqlite3 and the gateway package: no newer release.
