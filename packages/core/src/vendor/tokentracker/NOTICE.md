# TokenTracker collectors

Local parsers, quota readers, subscription records and pricing are adapted from
TokenTracker (MIT), revision `7f3d9bc4482868364a874a4d882fc143fbb1cb51`.
The original file hashes are in `upstream-files.json`.

`collector.cjs` is AgentRouter's local coordinator. It scans Claude and Codex
session files, including managed profile directories, in a worker. It also reads
OpenClaw, Grok, LM Studio, Gemini, OpenCode, Mimo, ZCode and Kilo CLI local stores
through their original parsers. It keeps
incremental cursors and compacted aggregate buckets under
`~/.agentrouter/collector`. Gateway request statistics remain separate.

`lib/offline-api.js` contains the original local aggregation helpers and native
statistics routes extracted from `local-api.js`, including hourly, daily, monthly,
heatmap and session browser endpoints. Cloud endpoints, CLI initialization, hook
installation and telemetry are not included. Pricing uses TokenTracker's loader
and local cache; provider requests use AgentRouter's network transport. The quota
observer does not rotate Codex refresh tokens. Existing TokenTracker subscription
dates are read as manually maintained data. Session analytics sidecars stay under
`~/.agentrouter/collector`.

`context.cjs` hosts Claude, Codex and Grok breakdowns. Claude and Codex include
managed profile roots; Claude ranges use the selected time zone. Categorizer
cache files stay under AgentRouter with private permissions and a 16-file bound.

Codex compaction accounting is additionally backported from upstream commit
`39b4a915` (token_usage_record, rollout and session parsers), with its regression
tests. AgentRouter retains its model-attribution rules; priority-tier pricing is
not part of this backport. Collector schema 4 rebuilds Codex aggregates and
preserves response-ID deduplication; session sidecar schema 15 invalidates old
cached summaries. Unlike upstream's dated cold-scan inventory, this coordinator
lists all managed/default rollout files on each scan, including older sessions.
Overview usage now reads the same local source scope as the usage page; gateway
metrics remain separate internally for system status and request diagnostics.

Pricing overrides refreshed from upstream v1.4.12 (2026-10-26):
`lib/pricing/curated-overrides.json` only; the seed snapshot and the
LiteLLM fetcher were already identical and stay untouched.

Session layer re-synced to upstream v1.4.12 (2026-10-26):
`session-analytics.js` and `rollout.js` now carry the upstream v27 sidecar,
including OpenCode/Kimi/OMP sources and the incomplete-inventory guard.
Re-applied AgentRouter adaptations: `ar_profile` tagging, profile roots from
`local-sources.profileHomes`, the `~/.agentrouter/collector` queue path, the
`getSessionTranscript` bridge, and the MiMo native-database session source
(`readMimoDbMessages`, mimo only — ZCode now comes from the upstream source).

Session-layer dependencies synced with the v1.4.12 resync (2026-10-26):
`codex-rollout-parser.js` (compaction onUsage, long-context priced delta),
`jsonl-lines.js` (per-record cap + oversized flag), `codex-service-tier.js`
(new), and `offline-api.js` (timezone passthrough). Without these the new
session layer produced buckets the usage queue disagreed with.

October 2026 targeted backports (base import remains unchanged):
- `987f5ec3`: ZCode sessions from `~/.zcode/cli/db/db.sqlite`. The db is rescanned
  per stat instead of cached per row, because one db yields many rows; the WSL
  branch of the upstream resolver is omitted until `wsl-probe` exposes
  `shouldProbeWsl`/`pickWin32Path`.

- `9cffe8e1`: Claude user-message identity follows fork lineage, including legacy count repair.
- `4c27f7b7`, `5b01653a`, `07f0e0e3`: OpenCode fingerprint owner correctness only;
  AgentRouter retains its own JSON cursor coordinator, without upstream cursor shards.
- `8d27a2db`: Grok billing fallback only when the unified billing period is absent.
- `d9b30009`, `8318160f`: Kimi official regional credentials/endpoints and fixed credential filenames.
- `dbcb0bfa`: prefer account-matched Claude Code usage cache. Retains AgentRouter's
  existing reset-boundary guard; does not import the upstream reset-notification state file.
- `fdd7d60b`: stat Codex rollouts whose name-date is within 30 days and re-read any
  that grew past the cursor. Older files still wait for the daily audit. Priority-tier
  Fast pricing stays out.
- `d7c7da40`: GPT-6.1 Sol standard rates, including the observed long-context premium.
- `49584cc9`: Cursor prices for Composer 2.5, Gemini 4 Argon, and Grok 4.6/4.7.
- `f13b084b`: Antigravity turns with sqlite usage metadata bill cached input, text
  output, and reasoning tokens. Turns without that metadata stay on the text estimate.
  Already-counted history is left in place.

Adapted regression fixtures live in `tests/collector/upstream`. Kimi's TOML parser
uses smol-toml 1.6.0 (MIT), bundled into the copied Kimi module at build time with
its license, including in desktop and CLI outputs.

- 2026-10-09: ported TokenTracker `5d4384db` session performance and pricing
  provenance, plus its session detail drawer and formatting helpers in the UI
  vendor directory. AgentRouter keeps its session list, extra client sources,
  managed-profile resume actions and date filters. Sidecar version is 16 here
  (upstream 14) to invalidate AgentRouter's existing version-15 records.

October 20, 2026 targeted backports:
- `750809bf35ceca9346eed6765db2c16485fa8e54`: Codex Zstandard rollouts,
  compressed snapshot cursors, archive/live transcript grouping. Adapted to
  AgentRouter's existing model-attribution state (no service-tier schema change).
- `1a7e14a364990796f082f9ba8d3bcc7fd00ca72d`: Grok shared-pool product
  attribution and duplicate Cursor pool suppression. Product shares are shown
  as consumed shares, never as separate remaining quotas.
- `6b96ca64f917231d27c86dd056ee6fd531cc5526`: OpenCode `-free` pricing.
- Reviewed `656367e6a5eb519e98594023a15c44c611bbe19a` (ZCode prune-window
  migrations): AgentRouter does not use upstream's `commands/sync.js` wipe/
  rebuild migration path. Its native DB parser and persisted aggregate queue
  retain collected history; no destructive upstream migration was imported.

November 10, 2026 targeted backports, reviewed against upstream v1.5.17
(`fba54de8e8fc96301ad3607e911181040b86fdb6`):
- `559d7c7`: lowercase ZCode `providerId`.
- `d7228d0`, `529227d`: WorkBuddy bounded JSONL reads, committed-byte cursors and
  incomplete UTF-8 tail retry. Only the local usage collector path is included.
- `f1fdd15`, `cf29548`: DeepSeek Harness fork ownership and safe historical repair.
- `ae64e97`, `c3b8643`: observed-only Codex model buckets and flattened-history
  migration. AgentRouter applies this per encoded configuration-instance source;
  sibling profiles never share an attribution group.
- `669e989`, `42102e0`, `6a0a1a7`: Grok 4.7/build-fast and Gemini Flash/Argon pricing.
- `5afb70b`, `196eaf3`: session sidecar reuse, stat signatures, scoped usage buckets
  and optional projections. AgentRouter sidecar version 29 invalidates older
  derived rows; `recheck` bypasses the scan TTL without discarding unchanged files.
- `d54f1650` and subsequent shared-cache fixes through v1.5.17, including
  `f037ed8e` and `afbf0283`: `limits-cache.js`. AgentRouter's adapter currently
  enables it for Cursor, Grok Bot and Grok Build, retaining single-account refresh,
  account/product isolation and the existing Claude Official local-only source.

This is a selective source backport, not a replacement of the full collector or
the upstream UI. Existing custom roots, profile attribution and AgentRouter data
paths remain authoritative. See `docs/issue-reviews/2026-11-10-upstream-sync.md`.

Pricing refreshed from upstream v1.5.24 (2026-11-18): Claude Fable 5.2 and its
fast mode (`31929b8f`), Gemini 4 Carbon/Hydrogen and Muse Wonder Cursor
variants plus Cursor Grok Bot subscription rows (`c58cf512`), GPT-6.2
Astra/Sol/Astra Law Standard rates (`ce771c64`), and the bounded contained-key
lookup that stops later numeric versions and preview SKUs from inheriting a
base model's rate. The GPT-6.2 Ultrafast promotion and its session-time
repricing are not part of this refresh.
Trae, Qoder and Antigravity collector changes do not apply to AgentRouter's
sources.

Refreshed from upstream v1.5.25–v1.5.27 (2026-11-25, `432156a1`): qwen4-max and
Claude Mythos 5.2 rates with unpinned Mythos aliases left unpriced (#1145),
Gemini 4 Neon Standard rates (#1149), Batch/Flex delivery tiers kept off
standard-rate aliases, provider-qualified LiteLLM exact lookups, free Grok Build
rows at zero cost, and Antigravity 2.34 limits read through `GetUserStatus` and
the daemon hub file after `GetUnleashData` was removed (#1159). Not included:
pricing refetches triggered by every unpriced model (AgentRouter keeps its daily
refresh), the source-recorded cost provenance of v1.5.27 (it serves TokenTracker's
cloud upload and dashboard), and the DeepAI Code source.

Pricing refreshed from upstream v1.5.32 (2026-11-27, `b37fc286`, #1179): GPT-6.2
Healthcare configurations at their Standard rates, the retired but callable
`qwen4-max-preview` id at the qwen4-max rate (dated preview snapshots stay
unpriced), and the official `grok-4.7-latest` alias. Reviewed and not included
from v1.5.28–v1.5.34: the Claude cli/sdk-cli dedup (#1167; no message in the
local Claude stores carries two request ids), the Codex session-cache and
legacy-bucket fixes (#1175, #1130; they repair code paths AgentRouter does not
have), the OMP transcript prefilter, Cloudflare account backends, T3 Code
quotas, Windows and macOS app fixes.

Refreshed from upstream v1.5.44 (2026-12-12): Antigravity Gemini 4 and Gemini
3.6–3.8 Flash serving-arm variants (`-control`, `-tiered`) and the `minimal`
effort level at the published rates, with unknown suffixes left unpriced
(`d4373890`, #1236; Antigravity `gpt-oss-120b-free` stays unpriced in
AgentRouter rather than free); MiniMax-M4 and
MiniMax-M3.1-Flash rates (`4a7f4a91`, #1237). Not included from
v1.5.35–v1.5.44: the Antigravity quota rewrite onto `agy usage --json` (it
replaces AgentRouter's newer remote/local quota merge, and `agy` reaches the
network only through the user's shell proxy wrapper), recorded-token
Antigravity billing, pi routed-backend pricing, Ollama/MLX collectors, the
forced-refresh TTL change (AgentRouter has no forced refresh caller), cloud,
dashboard and platform app changes.

AgentRouter differences in that refresh: a LiteLLM rate published for the
exact (provider-qualified) id wins over the Gemini 3.6–3.8 Flash guard and over
curated keys only contained in the id, so reseller rates such as
`empiriolabs/minimax-m3-1-flash` keep their own price. Antigravity
GetUserStatus estimates no longer fill the other model family's windows, since
AgentRouter labels primary/secondary as Claude and tertiary/quaternary as
Gemini.

December 2026 targeted backports, reviewed against upstream v1.5.62:
- `0a01bda9` (#1121, v1.5.50): Antigravity native `ModelUsageStats` mapping.
  Field 1 is a model enum and is no longer billed as input; field 9 is
  thinking and field 10 visible output; field 4 cache writes are billed; field
  11 response ids bill a copied turn once. `lib/antigravity-usage.js` and
  `lib/antigravity-native.js` are copied unchanged from that commit. A
  `conversations/<id>.db` without a brain transcript (agy CLI) is billed from
  the database. AgentRouter keeps its single-pass incremental parser instead of
  upstream's per-file contribution ledger: a cascade first billed from its
  database stays on it after a transcript appears, a transcript-billed cascade
  never falls back to its database, and database generations missing from a
  transcript are not supplemented. Instead of extractor revision 3's per-file
  reconciliation, `rebuild-antigravity.cjs` re-parses all Antigravity sessions
  once and replaces only Antigravity aggregates, and only when every previously
  parsed session is still present; otherwise counted history stays in place.
  Like upstream's `dbReadOk` guard, a session counted from its database is
  never rebuilt from text estimates: a missing or unreadable database aborts
  the rebuild before any queue or cursor changes, and it is retried next sync.
  The Antigravity Sessions browser, resume command and `status` changes are not
  included (AgentRouter's session browser has no Antigravity source).
- `372168df` (v1.5.46): the Codex quota disk cache and the two-minute aggregate
  are bound to `account_key`, a 24-hex hash of the ChatGPT account id. A cache
  without the current key is never served. Applied to AgentRouter's own Codex
  cache functions; Codex does not use the shared `limits-cache.js` adapter here.
  The Electron quota card (`providers/local-account-snapshots.ts`) keeps the
  last meters after a failed refresh only for the same `account_key`, matching
  the tray's account-switch rule.
- `3196fb4b`, `eb45a2c2` (#1246, v1.5.45/46) and the identity part of
  `372168df`: Grok Build 2.0 `cursor::session` logins in `~/.grok/auth.json`.
  No `cursor::*` scope or Cursor issuer is treated as an xAI OIDC login, so it
  is never refreshed against an OIDC token endpoint or written back. The
  session is exchanged in memory through `/auth/grok-build-xai-token` for the
  cli-chat-proxy product breakdown, with Cursor DashboardService RPCs as the
  fallback and a Grok 1.x auth.x.ai login as the fallback after a rejected
  session. All stages share one deadline and use `redirect: "error"`.
  AgentRouter differences: plan labels and the `/v1/settings` tier lookup are
  not imported (the Grok card keeps the bare brand). The quota cache adapter
  (`account-limits-cache.js`) stores a result under the `cache_identity` the
  fetcher reports, failing closed on null, and the Grok slot passes the
  in-flight identity through a provider timeout. The same-account Cursor Sand
  dedup compares the Cursor CLI user id with the session subject.
- `5425dd0b` (#1315, v1.5.61): the session browser reuses cached rows when only
  `session_index.jsonl` changed (re-reading just the Codex title) or only a
  transcript's ctime moved and its SHA-256 content digest still matches.
  Grouped Claude/Codex scans that skip an unreadable file keep the count on the
  entry, stay partial when reused and are rescanned by a refresh.
  `codex-rollout-parser.js` gains `onSkippedFile`. Batch sources here are
  ZCode, OpenCode, Kimi and OMP; MiMo native databases keep exact keys.
  AgentRouter sidecar version 30 invalidates older entries, which carry no
  digest.

Pricing refreshed from upstream v1.5.45–v1.5.62 (2026-12-19, reviewed through
`a31f352d`): GPT-6.3 Astra and Astra Healthcare (`ddec10b2`, #1267), GPT-6.1
Terra and GPT-6 Luna Healthcare with raw-suffix validation and Cline gateway
zeros (`2ac9e80d`, #1273), MiniMax-M4-Highspeed ahead of the MiniMax-M4
contained rule (`18d4d789`, #1286), and the Antigravity `gpt-oss-120b` alias
bounded to `-control`/`-tiered` (`fe25bd12`). The long-context premium now also
covers GPT-6.1 Terra and GPT-6.2 Astra/Sol (upstream `2e774e82`, `ce771c64`),
which the earlier refreshes left out of `computeRowCost`. Fast
(`priority_multiplier`) applies to observed priority subsets, as for GPT-6.2.
Curated entries and matcher guards are copied from upstream; `upstream-files.json`
keeps the base-import hashes, as in earlier pricing refreshes.

AgentRouter differences in that refresh: the GPT-6.3 guard sits before LiteLLM
exact, next to AgentRouter's GPT-6.2 guard, so bare and `openai/` aliases such
as `openai/gpt-6.3-astra` keep the curated Fast multiplier. A LiteLLM rate
published for a regional or reseller id (`azure/us/gpt-6.3-astra`,
`us.openai.gpt-6.3-astra`, `databricks/system.ai.gpt-6-3-astra`) still wins,
as in the v1.5.44 rule. An unknown GPT-6.3 SKU is priced only by an exact or
canonical-provider LiteLLM entry for that SKU, as upstream. Batch/Flex GPT-6.2
and GPT-6.3 ids are priced likewise only by such an entry (AgentRouter's GPT-6.2
guard used to give them the Standard rate), at Standard, and the GPT-6.1 Terra,
GPT-6.2, GPT-6.3 and Healthcare long-context premium is never applied to
Batch/Flex rows. The Terra/Luna Healthcare guard reuses AgentRouter's
`unpricedByNormalizer` and `deliverySku` checks. `gpt-oss-120b-free` from
Antigravity stays unpriced (AgentRouter keeps only OpenCode's `-free` rule).
Not included: base `gpt-6.1-terra`/`gpt-6-luna` and the other upstream #890/#943
curated keys (pending decision), Cloudflare/D1 rate syncs, the FreePi source,
Cursor billing-item currency checks and session repricing by pricing revision.

Pricing refreshed from upstream v1.5.63-v1.5.70 (2026-12-26): Claude Opus 5.6,
Sonnet 5.6, Opus 5.5 Fast, Fable 5.1 and GPT-6.3 Astra Law (#1326), Kimi K3.2
Flash and the OpenAI Cyber models (#1330), GLM-5.4 and GLM-5.3-FlashX (#1319),
Step 5 (#1323), MiMo V2.6 (#1324) and Gemini Helium (#1318, #1320). Not included:
the positive lookup cache (#1325) and the iFlytek Spark rates (AStudio is not a
source here). `collector.cjs` now refreshes the price list daily; the loader
checks the cache age only once per process.
