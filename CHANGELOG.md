# Changelog

## Unreleased

### Fixes
- Price Claude Opus 5.6 and Sonnet 5.6 at their own rates; Opus 5.6 was billed as Opus 5 and Sonnet 5.6 as free. Also add Claude Opus 5.5/5.6 Fast, Fable 5.1, GLM-5.4, GLM-5.3-FlashX, Kimi K3.2 Flash, Step 5, MiMo V2.6, Gemini Helium, GPT-6.3 Astra Law and the OpenAI Cyber models.
- Refresh the online price list every day while AgentRouter stays open, instead of only at startup.
- Count each Claude Code reply once in the session browser's token totals; a reply saved as several lines was counted once per line.
- Show the assistant's replies in sessions from recent OpenCode versions.
- Read Antigravity's full transcript when there is one, so long replies and tool output are no longer cut off.
- Let Codex compact long sessions on third-party providers that reject a `tool_choice` without tools.
- Return the space of deleted request logs to the disk; the log database kept the largest size it ever had.
- Remove expired request logs after startup, even when no new request arrives.

## 1.14.0-rc.8 - 2026-12-20

### Features
- Hide the usage summary cards or the whole usage limits section in the expanded Dynamic Island from the tray menu's new Island Content submenu.
- Give the Dynamic Island its own limit display settings (shown providers, order, used or remaining, subscriptions), separate from the menu bar panel and starting from its current choices.

### Fixes
- Remove the empty strip under the Dynamic Island's session list when the usage summary and limits are hidden.

### Maintenance
- Sign local macOS builds on machines with a Developer ID certificate again.

## 1.14.0-rc.7 - 2026-12-20

### Fixes
- Keep the Dynamic Island open while a popover opened from it is showing, so the limit display settings and limit explanations can be reached with the pointer.

## 1.14.0-rc.6 - 2026-12-20

### Features
- Show live Claude Code and Codex sessions in the Dynamic Island: counts of sessions that need you, just finished or are running next to the notch, and a list on hover that brings the session's Claude or Codex window or terminal tab forward. Status comes from Claude Code's own session registry, Claude Desktop's session index and Codex rollouts; no hooks are installed.

### Fixes
- Find Claude Desktop sessions in renamed app data directories (such as `ClaudeNetwork/desktop`) before resuming, so opening a session from the session browser focuses the existing Desktop session instead of importing a copy.
- Count Antigravity tokens from the correct native fields (no model id billed as input, thinking and output no longer swapped, cache writes counted), bill copied turns once, include agy CLI conversations without a transcript, and rebuild earlier Antigravity history once when every session can be re-read.
- Keep trust levels, MCP servers and other edits in `~/.codex/config.toml` when a Codex takeover ends; only AgentRouter's own keys and provider table are reverted.
- Stop resending a rejected Codex refresh token, share concurrent refreshes and ask for `codex login` when the login has expired.
- Show questions sent from the Claude desktop Code tab and Qoder in the session browser, and stop treating interrupt markers as questions.
- Resume Codex sessions from AgentRouter profile and extra Codex homes with their own `CODEX_HOME`.
- Read Grok Build 2.0 logins for the Grok Build quota, and never show another ChatGPT account's Codex quota after switching logins.
- Price GPT-6.3 Astra and Healthcare, GPT-6.1 Terra and GPT-6 Luna Healthcare, and MiniMax-M4-Highspeed at their own rates; apply the long-context premium to GPT-6.1 Terra and GPT-6.2 Astra/Sol and the Fast multiplier to GPT-6.3.
- Reuse session-browser rows when Codex only renames a thread, and pause tray background refreshes while the display sleeps or the screen is locked.

### Security
- Move the desktop app to Electron 45.8.2 (Chromium 156) with better-sqlite3 13; Electron 42 no longer receives security fixes.
- Copy other apps' session databases into a private temporary folder and quote curly apostrophes in PowerShell resume commands.

### Maintenance
- Upgrade the bundled ai-memory to 3.7.5.
- Refresh the bundled model catalog (generated 2026-12-20).

## 1.14.0-rc.5 - 2026-12-15

### Fixes
- Fill context, pricing, reasoning and image presets for relay providers from the model id when the provider itself is not in the model catalog, preferring the model maker's record (`baosiai/claude-opus-5-5` → `anthropic/claude-opus-5-5`).
- Resolve bare model ids that several catalog owners list to the maker's record instead of treating them as unknown, so relay models get catalog limits, 1M context variants and Codex reasoning levels.
- Show each model's preset (context, input/output price, reasoning range) in the provider model list, mark models without one as not recognized, and name the catalog record a preset came from.
- Point the Kimi Code preset at the renamed `kimi-code-plan-cn` catalog provider.

### Maintenance
- Refresh the bundled model catalog (generated 2026-12-15) and require release builds to ship a catalog generated within 30 days of the release commit.

## 1.14.0-rc.4 - 2026-12-12

### Features
- Read Antigravity sessions from every app data directory (desktop, IDE and CLI) and merge them into one list.

### Fixes
- Complete Antigravity quotas when the remote summary omits the Gemini buckets, merging each model family from a single source.
- Re-point ai-memory hooks written with `$HOME`-relative or JSON-escaped runtime paths after a runtime upgrade.
- Show the Pi logo for Pi rows routed through other providers, and a plain badge for Prime Agent rows.
- Keep a provider's published LiteLLM rate for its exact model id ahead of Gemini Flash guards and contained curated keys.

### Maintenance
- Price Antigravity Gemini serving-arm variants, `gpt-oss-120b` free and MiniMax M4 / M3.1 Flash.
- Upgrade the bundled ai-memory to 3.7.4.

## 1.14.0-rc.3 - 2026-11-27

### Maintenance
- Add GPT-6.2 Healthcare, qwen4-max-preview and grok-4.7-latest pricing.
- Upgrade the bundled ai-memory to 3.6.4.

## 1.14.0-rc.2 - 2026-11-25

### Features
- Generate images natively in Codex profiles through a configured Images API provider and model.

### Fixes
- Launch the Codex app-server under ChatGPT's signed Node in the current ChatGPT.app layout.
- Read Antigravity 2.34 quotas after the removal of GetUnleashData.
- Price free Grok Build rows at zero and keep Batch/Flex tiers and unpinned Claude Mythos aliases off standard rates.

### Maintenance
- Add qwen4-max, Claude Mythos 5.2 and Gemini 4 Neon pricing.
- Upgrade the bundled ai-memory to 3.6.2.

## 1.14.0-rc.1 - 2026-11-18

### Features
- Restore the original Claude Code or Codex settings of a system-default profile from Agent profiles; the takeover is disabled first and only AgentRouter-owned keys are reverted.
- Turn off deferred tool loading per provider for upstreams that reject `defer_loading`.
- Show selected models that are no longer configured and remove them from a profile.
- Advertise reasoning metadata on the OpenAI-compatible `/v1/models` endpoint.
- Add Z.ai and MiniMax plan quota meters.
- Open the main window at a working size instead of full screen and remember its size and position.

### Fixes
- Explain failed gateway attempts with the provider, model and upstream cause, plus how to restore a broken system-default profile.
- Send terminal errors at SSE event boundaries and report truncated upstream streams.
- Drop readable reasoning history before official OpenAI Responses calls so Codex conversations no longer stop with 400 after switching models.
- Keep vendor thinking parameters, take completion limits from the model author, and keep Anthropic `tool_result` images for other protocols.
- Stop forwarding client proxy headers and cookies upstream; apply `API_TIMEOUT_MS` to the gateway child.
- Count each request's outcome once in usage statistics and fix the provider usage series.
- Keep stale profile model selections consistent, honor provider credential priority, and leave empty model groups out of the overview.
- Harden Docker management origins, redact provider secrets in the web console and run container services as a non-root user.
- Hide console windows for gateway and MCP child processes on Windows.

### Maintenance
- Refresh pricing for Claude Fable 5.2, GPT-6.2, Gemini 4 and Muse Wonder.
- Upgrade the bundled ai-memory to 3.5.0 and the desktop runtime to Electron 42.11.18.

## 1.13.0 - 2026-11-10

### Features
- Display Claude Official subscription quota using account- and organization-matched local snapshots, with no additional Claude API requests.
- Filter usage by client and configuration instance, including separate Claude Code and Claude Official activity.
- Apply overview model selection to collected usage and preserve localized client choices.
- Refresh the overview layout and shared theme, controls and status components.

### Fixes
- Preserve observed Codex model attribution per configuration instance, including safe migration of historical buckets without duplicating usage.
- Keep incomplete WorkBuddy records for the next scan, recognize ZCode provider IDs, and deduplicate DeepSeek Harness fork history without dropping unreadable historical data.
- Retain valid Cursor and Grok quota snapshots during transient failures, with account, product, reset-time and concurrent-refresh guards.
- Recognize Claude-generated session titles and MiMo subagents and imported history while preserving existing custom directory discovery.
- Refresh Grok and Gemini model pricing and aliases.

### Performance
- Reuse unchanged session analytics sidecars on refresh and rebuild corrupt caches safely.
- Index two-character Chinese, Japanese and Korean search terms locally.

### Maintenance
- Upgrade the bundled ai-memory source and pinned runtimes from 3.2.5 to 3.4.5; preserve MiMo's completed-turn recall contract and verify migration from the old database format.

## 1.13.0-rc.2 - 2026-11-10

### Features
- Filter usage by client and configuration instance, including separate Claude Code and Claude Official activity.
- Apply overview model selection to collected usage and preserve localized client choices.
- Refresh the overview layout and shared theme, controls and status components.

### Fixes
- Preserve observed Codex model attribution per configuration instance, including safe migration of historical buckets without duplicating usage.
- Keep incomplete WorkBuddy records for the next scan, recognize ZCode provider IDs, and deduplicate DeepSeek Harness fork history without dropping unreadable historical data.
- Retain valid Cursor and Grok quota snapshots during transient failures, with account, product, reset-time and concurrent-refresh guards.
- Recognize Claude-generated session titles and MiMo subagents and imported history while preserving existing custom directory discovery.
- Refresh Grok and Gemini model pricing and aliases.

### Performance
- Reuse unchanged session analytics sidecars on refresh and rebuild corrupt caches safely.
- Index two-character Chinese, Japanese and Korean search terms locally.

### Maintenance
- Upgrade the bundled ai-memory source and pinned runtimes from 3.2.5 to 3.4.5; preserve MiMo's completed-turn recall contract and verify migration from the old database format.

## 1.13.0-rc.1 - 2026-10-29

### Features
- Display Claude Official subscription quota in the menu bar and overview using account- and organization-matched local desktop snapshots.
- Show snapshot age and leave unknown reset times unset; no additional Claude API requests or credential extraction.

## 1.12.1 - 2026-10-29

### Fixes
- Show only manually added collection directories in Data sources, keep switches aligned, and preserve automatic collection of default and managed-profile directories.
- Avoid forcing a full usage rebuild when enabling or disabling one directory; retain unavailable custom locations for removal.
- Preserve displayed statistics while collection runs and prevent stale trend requests from replacing newer filters.

### Performance
- Cache verified Codex session aggregates across restarts and reuse unchanged historical sessions across midnight; reparse changed files and recover safely from corrupt caches.
- Avoid redundant decoding of compressed Codex archives and unnecessary timezone conversion for non-usage records.
- Isolate transcript analysis from ordinary usage queries, reuse unchanged aggregate files, and cache asynchronous macOS profile lookups.

## 1.12.0 - 2026-10-27

### Features
- Add Settings → Data sources for additional Claude Code and Codex directories, shared by usage collection and the session workspace.
- Add Muse Code and OpenSquilla usage collection and expand ZCode, OpenCode, Kimi and oh-my-pi session analytics.
- Bundle ai-memory 3.2.5 and recognize newer Codex, Claude Code and Antigravity CLI records.

### Fixes
- Share Windows AppData collection settings with native sessions and keep workers inside the configured runtime home.
- Preserve OMP historical totals during migration, include new messages and files, and keep incomplete JSONL tails available for the next scan.
- Keep MiMo sessions after temporary database read failures and retry incomplete inventories.
- Resolve official Kimi model configuration from the correct installation directory.
- Include Codex compaction usage, long-context and observed speed-tier costs in date-filtered session statistics.
- Read both Codex archive extensions and remove sibling encodings together during cleanup.
- Match the bundled memory version to the runtime supervisor so the upgraded service can start.

### Maintenance
- Resolve draft publication by release ID, resume verified uploads and test publication lifecycle guards.
- Install the macOS XcodeGen prerequisite and compile the WidgetKit extension in PR checks.
- Validate compatibility-based version increments, release notes and RC promotion; verify every platform artifact before publishing a release.


## 1.12.0-rc.4 - 2026-10-27

### Maintenance
- Resolve draft releases by their numeric API ID and resume complete or partial drafts without re-uploading verified assets.
- Exercise publisher creation, resume, digest rejection, immutable reruns and release channels end to end.

## 1.12.0-rc.3 - 2026-10-27

### Maintenance
- Restore the macOS XcodeGen build prerequisite and compile the WidgetKit extension in pull-request checks.

## 1.12.0-rc.2 - 2026-10-27

### Fixes
- Share custom source configuration with the native Windows AppData index and managed profile directories.
- Keep collector workers inside the configured runtime home, including isolated previews.

## 1.12.0-rc.1 - 2026-10-27

### Features
- Add Settings → Data sources for additional Claude Code and Codex directories, shared by usage collection and the session workspace.
- Add Muse Code and OpenSquilla usage collection and expand ZCode, OpenCode, Kimi and oh-my-pi session analytics.
- Bundle ai-memory 3.2.5 and recognize newer Codex, Claude Code and Antigravity CLI records.

### Fixes
- Preserve OMP historical totals during migration, include new messages and files, and keep incomplete JSONL tails available for the next scan.
- Keep MiMo sessions after temporary database read failures and retry incomplete inventories.
- Resolve official Kimi model configuration from the correct installation directory.
- Include Codex compaction usage, long-context and observed speed-tier costs in date-filtered session statistics.
- Read both Codex archive extensions and remove sibling encodings together during cleanup.
- Match the bundled memory version to the runtime supervisor so the upgraded service can start.

### Maintenance
- Validate compatibility-based version increments, release notes and RC promotion; verify every platform artifact before publishing a release.

## 1.11.0 - 2026-10-23

### Features
- Organize memory with models already configured in AgentRouter, using a dedicated gateway API key and separate ai-memory usage attribution.
- Keep custom OpenAI-compatible endpoints available as an alternative model source, with credentials isolated when changing sources or destinations.

### Fixes
- Refresh unchanged, AgentRouter-managed lifecycle hooks when starting memory after a bundled runtime upgrade.

## 1.10.7 - 2026-10-22

### Fixes
- Keep trend tooltips and active points on the selected date when day or month labels repeat across history.
- Preserve model token totals and recorded turns when combining trend buckets; clarify recorded-turn and cached-input labels.
- Calculate model and client costs per original usage bucket so summaries retain time-of-use discounts, long-context pricing and reported costs consistently with the trend.

## 1.10.6 - 2026-10-21

### Fixes
- Simplify session tool calls to one disclosure with readable input/output sections and compact argument previews.
- Constrain user-message width, collapse memory citations, and correct nested disclosure arrows.

## 1.10.5 - 2026-10-21

### Features
- Add a complete gateway monitor with timezone-aware ranges, refresh controls, latency and failure analysis, model/channel/client rankings, flow and activity heatmaps.
- Restructure Overview around local usage trends, model costs, client activity and compact gateway status.
- Bundle ai-memory 3.1.2.

### Fixes
- Read compressed Codex rollouts and group archived/live session records without duplicate usage.
- Correct Grok shared-pool attribution and OpenCode free-model pricing.
- Keep monitoring charts mounted during range changes; coalesce rapid switches and preserve chart zoom on refresh.
- Match percentile sparklines to their headline metrics and label missing observations explicitly.

## 1.10.4 - 2026-10-20

### Fixes
- Use MiMo v2.6 Pro and Flash in Xiaomi standard and regional Token Plan presets.
- Migrate retired MiMo v2.5 models and safely identified saved references for official Xiaomi endpoints, preserving custom providers, metadata, and ambiguous selections.

## 1.10.3 - 2026-10-15

### Fixes
- Open the request-log JSON viewer across the window on the page surface, with the payload scrolling inside the viewer.

## 1.10.2 - 2026-10-15

### Features
- Bundle ai-memory 3.0.0. An already running memory service stays on its current build until AgentRouter starts this version. Back up the memory directory before that restart.
- Show a memory client preview as the current file plus the configuration that would be added, and allow that preview to be collapsed.
- Price GPT-6.1 Sol, Cursor Composer 2.5, Gemini 4 Argon, and Grok 4.6/4.7, including Fast variants and the GPT-6.1 Sol long-context premium.

### Fixes
- Re-read Codex rollout files from the last 30 days when they grew past the saved offset.
- Bill Antigravity turns from recorded usage when it is present, and keep the text estimate when it is not.
- Ignore new CodeBuddy progress, usage, and metadata records so they are not added on top of message tokens.
- Re-read session databases on refresh when the file timestamp did not change. Copilot, Cursor, and Hermes databases that exist but cannot be read keep their indexed sessions.
- Start the Agent and project lists collapsed.
- Connect the OpenCode memory client to the version 1 plugin. OpenCode 2 keeps its own plugin.

## 1.10.1 - 2026-10-14

### Fixes
- Keep the session page to search and reading. Agents and projects filter the list from the primary sidebar, a session opens on its latest messages, and Codex memory citations show the note, file range and source session.
- Apply memory MCP and hook installation to AgentRouter-managed Claude and Codex profiles. A management server started without a gateway reuses the memory service that is already running.

## 1.10.0 - 2026-10-13

### Features
- Add an integrated session workspace with local search, transcripts, branches, favorites, exports, client resume, activity statistics, memory-file browsing, cleanup and SSH sources.
- Bundle an independently maintained session engine, CLI and optional MCP/client plugins derived from Wake (by @iAmCorey), with MiMo support and isolated AgentRouter profile discovery.

### Fixes
- Hide injected session metadata before pagination and correct branch navigation, favorite search limits, stale memory-file responses and database-backed session hiding.
- Migrate legacy Codex provider display names to AgentRouter without changing provider IDs or custom names.
- Stop Docker redirects from disclosing management tokens (upstream by @mertkayacs), and accept tokens beginning with a hyphen.

## 1.9.11 - 2026-10-09

### Features
- Add session details with per-model usage, pricing provenance, partial-cost indicators and estimated request performance, while preserving existing client filters and resume actions.

### Fixes
- Handle interrupted upstream streams, preserve response headers in traces, and improve Codex session affinity and protocol-aware model routing.
- Bound OpenRouter catalog requests and preserve custom model-list endpoints.
- Correct Claude fork deduplication, OpenCode fingerprint ownership, Grok quota fallback, Kimi credential discovery and Claude account-specific quota cache selection.
- Translate session token breakdown labels and prevent narrow columns from wrapping numbers vertically.

## 1.9.10 - 2026-10-09

### Fixes
- Keep overview usage-trend labels inside the chart. The compact axis uses a short scale that covers the peak, and the label width follows the text.
- Keep a rolling 24-hour trend in chronological order when the window starts and ends on the same clock hour. The later copy and each new calendar day include the date, so the right edge stays on the current hour.

## 1.9.9 - 2026-10-09

### Fixes
- Fix overview hourly usage trend axis in non-UTC timezones to align 24h and today hourly buckets with local calendar hours.
- Fix overview subscription account meter bar colors to reflect remaining allowance rather than account refresh status.

## 1.9.8 - 2026-10-07

### Features
- Add native memory management with bundled ai-memory 2.5.2, scoped project setup, client integration, and local authenticated access.
- Capture completed MiMo turns automatically and recall them in subsequent conversations without manual session finalization.

### Fixes
- Classify Grok Bot usage separately from Cursor across historical statistics and filters without changing token totals.
- Launch macOS desktop profiles through LaunchServices while preserving proxy environments, isolated configuration, and process tracking.
- Handle non-JSON gateway error responses without crashing the response pipeline.

## 1.9.7 - 2026-09-30

### Fixes
- Reuse menu bar brand assets for local subscription icons, including GitHub Copilot, with dark-mode support.
- Sort overview subscriptions before provider balances and keep name ordering stable across refresh status changes.

## 1.9.6 - 2026-09-30

### Fixes
- Hide failed local login entries without usable quota from overview accounts, while retaining saved quota and configured-provider errors.
- Encode OAuth form bodies before crossing the collector worker bridge, fixing Antigravity structured-clone failures.
- Keep trend endpoint labels inside the chart and avoid overlapping ticks at narrow widths.

## 1.9.5 - 2026-09-30

### Fixes
- Include locally authenticated subscription quotas in overview account balances while retaining gateway balances and deduplicating the same Codex login.
- Display Grok Bot separately from Cursor with its reported subscription name, including SuperGrok Heavy.
- Refresh only the selected subscription account and retain saved quotas when refresh fails.

## 1.9.4 - 2026-09-30

### Fixes
- Use local session collection consistently for overview usage, including Codex and Claude sessions outside the gateway.
- Recover missing Codex compaction usage without counting repeated response records twice.
- Share rolling day/week/month/all-time trend queries between the window and native menu, preserving cross-midnight points and full history.
- Distinguish calendar-today and rolling-24-hour overview chart axes.

### Maintenance
- Validate source and native macOS code in pull requests before release; publish tags and packages from the merged release request.

## 1.9.3 - 2026-09-30

### Fixes
- Show saved overview usage immediately while slow local collection refreshes in the background, with loading and failure states.
- Refresh only the selected provider credential from an account row, and add a separate refresh-all action.
- Preserve displayed balances on refresh failures and prevent older polling responses from overwriting manual refreshes.

## 1.9.2 - 2026-09-30

### Fixes
- Use rolling windows for local usage and trends, preserving cross-day hours and cross-year months.
- Keep the full 24-hour trend axis for empty and sparse activity, including zero-usage hours.
- Retain the boundary aggregation bucket and document the local collector's time precision.

## 1.9.1 - 2026-09-29

### Features
- Added Serply to Fusion web search (upstream by @googio).

### Fixes
- Discover the relocated bundled Codex CLI in newer ChatGPT desktop apps, so isolated profiles launch without relying on the desktop shell PATH.
- Preserve tool results when replacing Claude Code automatic compaction prompts (upstream by @pomelogo).
- Restore public OpenCode Zen free-tier import compatibility (upstream by @diogomcd).

## 1.9.0 - 2026-09-23

### Fixes
- The desktop pet follows the pointer again, and a click still opens its bubble.
- Building the pet character menu no longer crashes the native menu bar and falls back to the old usage panel.
- The menu bar icon stays still while the status item is pressed, so reordering it does not hitch and snap back.

## 1.8.0 - 2026-09-22

### Features
- Restyled Settings, Providers, and Agent Profiles as grouped lists instead of sparse full-width tables.
- Colored heatmap tool ranks with VS Code Icons and animate usage bars from zero when the page opens.

### Fixes
- Record stream timing on the single-gateway path: first text, output gaps, and speed-sample status now flow from collection through raw-trace sync into request logs. Older logs without those timestamps stay unchanged.

## 1.7.0 - 2026-09-22

### Features
- Added independent default time ranges for Overview, Usage, Sessions, and Trend under Settings → General.
- Added OpenCode Go provider discovery, credentials, session headers, model discovery, and official account usage mapping (upstream by @Aser-Osama).
- Added validated stream-speed samples and detailed timing metrics to request logs while preserving existing first-token metrics (upstream by @musistudio).
- Filtered provider model candidates by protocol and distinguished OpenCode Zen and Go imports.
- Updated the bundled model catalog to 4,732 models.

### Fixes
- Price routed models instead of rule aliases and recognize provider-prefixed response models in usage attribution (upstream by @cpruijsen and @zeal-up).
- Refresh routed-model headers during fallback, normalize DeepSeek/OpenCode cache usage, coalesce unsigned Anthropic thinking fragments, and resolve Claude Code helper-auth conflicts (upstream by @musistudio).
- Include per-attempt upstream causes in gateway errors and improve context-limit error messages (upstream by @zeal-up and @musistudio).
- Raise the gateway configuration-acceptance timeout to 30 seconds and allow overrides (upstream by @fszcd).
- Propagate stream cancellation and upstream read errors without leaving detached readers.
- Restore Overview's right-aligned date controls and evenly spaced, edge-aligned statistics; remove duplicate settings headings.
- Preserve Heatmap's original 11px cells, layout, and colors, with natural horizontal scrolling only when needed.
- Accept CLI `--daemon`, include the log-body worker in Docker builds, and correct TypeScript project configuration (upstream by @syf2211, @deymosh, and @ntdatt812).

### Performance
- Wait for configuration before the initial Overview query, default to today instead of all history, and prevent overlapping polls.
- Request the selected Sessions date window rather than loading all session metadata first.

## 1.6.11 - 2026-09-21

- Unified custom date selection across Overview, Usage, Trend and enlarged trend charts with the Usage page calendar.
- Apply date changes only after confirmation; Cancel, Escape and outside clicks preserve the active range and discard unsubmitted selections.
- Standardized localized date labels and keyboard navigation across shared period controls.
- Preserved all-time Overview statistics and earlier local history, fixed the daily trend window limit for older gateway records, and kept tray ranges independent of Overview-only options.

## 1.6.10 - 2026-09-21

- Made the shared Usage-style custom date range activate consistently when opened, so Overview, Usage and Trend use the same period/date-range behavior.

## 1.6.9 - 2026-09-21

- Finalized the shared period/date-range tabs release and updated Overview component coverage for the unified Usage-style tabs.

## 1.6.8 - 2026-09-21

- Completed the shared period/date-range tabs refactor across Overview, Usage and Trend, including TypeScript declarations for the shared control.

## 1.6.7 - 2026-09-21

- Extracted the Usage period/custom date-range tabs into a shared component and reused it in Overview and Trend for consistent styling and behavior.

## 1.6.6 - 2026-09-21

- Fixed the release build after the shared custom date-range picker refactor.

## 1.6.5 - 2026-09-21

- Unified custom date-range selection across Overview, Usage and Trend with the Usage page calendar popover.
- Replaced Overview's native date inputs and Trend's hand-built popup with the shared date-range picker.

## 1.6.4 - 2026-09-21

- Fixed tray compact number units to follow the selected interface language instead of the operating-system locale.
- Removed the render-time TokenTracker locale mutation and synchronized locale changes through language preference and system-language events.

## 1.6.3 - 2026-09-21

- Unified compact number formatting across Overview, Usage, Trend, Heatmap and Sessions so Chinese uses 万/亿/万亿 and English uses K/M/B/T.
- Made full-value tooltips and ordinary counters follow the selected interface locale, and removed the separate TokenTracker unit-system localStorage preference.
- Replaced per-page language inference with a single app-level locale sync for vendored TokenTracker views.

## 1.6.2 - 2026-09-20

- Fixed overview model, client and provider analysis to ignore empty rows and keep aggregate totals aligned with the displayed breakdown.
- Fixed the Chinese overview empty state so model usage no longer falls back to English.

## 1.6.1 - 2026-09-20

- Added Cursor, MiMo and ZCode quick filters to the Sessions page.

## 1.6.0 - 2026-09-20

- Added direct local usage collection for Cursor and expanded TokenTracker-compatible sources, including MiMo and ZCode, with model, client and session attribution.
- Added Cursor branding to the usage overview and fixed native tray provider icons that were missing when Swift Package asset-catalog resources were loaded from the wrong bundle.
- Improved local usage aggregation and overview coverage for provider models, client analysis and session statistics.

## 1.5.0 - 2026-09-19

- Refreshed the management UI across providers, agent profiles, settings, routing, logs and observability with a consistent overview layout.
- Kept provider and agent profile creation/editing in focused dialogs, with a single checkable model list and accurate allowed-model counts.
- Improved request logs and observability pages with full-width layouts, responsive headers and smoother data presentation.
- Fixed stale provider model entries from inflating agent profile allowlists during automatic model refresh.
- Added UI style guidance and coverage for the refreshed flat pages and provider/profile interactions.


## 1.3.0 - 2026-09-17

- Added Sessions, Trend and Heatmap as first-level sidebar pages next to Usage.
- Trend page shows TokenTracker totals above a full-width usage curve with complete day/week/month/year/total/custom axes, including empty buckets.
- Total trend fills empty months so the chart can pan through months without usage.
- Custom ranges can cross years, and long custom charts use monthly ticks instead of overlapping daily labels.
- Heatmap page follows the Codex profile layout: local avatar and name, lifetime/peak/streaks, contribution calendar, hover tooltips, and most-used tools with mapped names and icons.
- Sessions resume actions use the matching AgentRouter profile CLI/App buttons when the session lives under a profile home.
- Overview account balance uses horizontal rows, client analysis no longer labels empty clients as unknown, and the token-mix widget is removed.
- System status shows one DeepSeek-style 180-day uptime row per provider, with card height growing to fit.
- Solid window backgrounds on macOS so the UI stays opaque on newer system versions.
- Updated the code map for the local usage collector, heatmap, trend and session resume flows.

## 1.2.1 - 2026-09-16

- Restored TokenTracker model attribution without inferring historical models from later thread settings.
- Display unattributed models as Other at the end of usage and cost detail lists.
- Prefer an available stable Apple signing certificate for local macOS builds, preserving application identity across updates.

## 1.2.0 - 2026-09-16

- Added a local-session usage page with tool/model filters, cost details and nested context breakdowns.
- Added native macOS tray, desktop pets, Dynamic Island and WidgetKit integration, with unified application icons.
- Collect local Claude, Codex, OpenClaw, Grok, Mimo, ZCode, LM Studio, Gemini, OpenCode and Kilo CLI data independently of gateway logs.
- Recover Codex model attribution from thread settings and unique session/turn evidence, with a guarded rebuild of existing statistics.
- Correct MCP namespace separators so context tools are grouped under their actual servers.
- Surface upstream stream failures instead of silently reporting successful completion.

## 1.1.2 - 2026-09-14

- Moved distribution and automatic update checks to the independent zhangqinzhong/AgentRouter repository.
- Updated documentation and download links for the new repository.

## 1.1.1 - 2026-09-14

- Corrected desktop publisher, copyright display, and repository metadata.
- Included the original MIT license in desktop distributions.
- Fixed documentation deployment for this repository’s GitHub Pages URL.
- Corrected the Docker workflow’s image namespace and release defaults.

## 1.1.0 - 2026-09-13

- Added profile launch aliases, per-profile YOLO mode and saved CLI arguments.
- Added direct terminal launch with Otty, iTerm2 and system terminal selection on macOS.
- Bring Otty to the foreground and keep launch/copy actions directly accessible.
- Support Command-W to close macOS windows while the gateway stays running.
- Restore Claude authentication when disabling a profile without overwriting user hooks and preferences.
- Ported upstream plugin error handling and Claude Design streaming/redirect fixes (by @musistudio).
- Added average-throughput help and refreshed product documentation and demo data.

## 1.0.1 - 2026-09-13

- Ported remaining upstream settings save/reconciliation and provider reference updates (by @musistudio).
- Added unsaved draft protection and the Claude advanced settings editor (by @musistudio).
- Updated the bundled model catalog and Codex base instructions (by @musistudio).
- Preserved AgentRouter branding, log retention and timing metrics.

## 1.0.0 - 2026-09-13

Initial independent AgentRouter release.

- Unified AgentRouter desktop and menu bar branding.
- Added request timing/rate columns and configurable log retention.
- Fixed orphaned request payload files and duplicate trace replay storage.
- Ported upstream credential concurrency, database initialization retry, protocol-aware token limits, and retry handling fixes (by @musistudio).
- Configured releases and update checks for the AgentRouter repository.
