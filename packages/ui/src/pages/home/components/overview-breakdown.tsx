import {
  Button,
  cn,
  formatCompactNumber,
  formatUsdCost,
  GatewayProviderConfig,
  UsageComparisonRow,
  UsageStatsSnapshot,
  useAppText,
} from "../shared/index";
import { useState } from "react";
import { groupClassName, noticeClassName, SectionHeader } from "./page-primitives";
import { localAccountIcons } from "../shared/local-account-icons";
import { ProviderIcon } from "@/vendor/tokentracker/ui/dashboard/components/ProviderIcon";
import { getModelColor } from "@/vendor/tokentracker/ui/dashboard/components/TrendMonitor";
import openaiIconUrl from "@/assets/provider-icons/openai.png";
import anthropicIconUrl from "@/assets/provider-icons/anthropic.png";
import deepseekIconUrl from "@/assets/provider-icons/deepseek.ico";
import zhipuIconUrl from "@/assets/provider-icons/zhipu-cn-general.png";
import geminiIconUrl from "@/assets/provider-icons/gemini.svg";
import moonshotIconUrl from "@/assets/provider-icons/moonshot.ico";
import bailianIconUrl from "@/assets/provider-icons/bailian.ico";
import minimaxIconUrl from "@/assets/provider-icons/minimax.ico";
import mistralIconUrl from "@/assets/provider-icons/mistral.webp";
import nvidiaIconUrl from "@/assets/provider-icons/nvidia.svg";
import openrouterIconUrl from "@/assets/provider-icons/openrouter.ico";
import siliconflowIconUrl from "@/assets/provider-icons/siliconflow.png";
import xiaomiMimoIconUrl from "@/assets/provider-icons/xiaomi-mimo.png";
import grokIconUrl from "@/assets/agent-logos/grok.ico";
import codexIconUrl from "@/assets/agent-logos/codex.png";
import claudeCodeIconUrl from "@/assets/agent-logos/claude-code.png";
import kiloIconUrl from "@/assets/agent-logos/kilo.svg";
import openCodeIconUrl from "@/assets/agent-logos/opencode.ico";
import piIconUrl from "@/assets/agent-logos/pi.svg";
import workbuddyIconUrl from "@/assets/agent-logos/workbuddy.png";
import zcodeIconUrl from "@/assets/agent-logos/zcode.png";
import cursorIconUrl from "@/assets/agent-logos/cursor.svg";
import acodeIconUrl from "@/vendor/tokentracker/assets/acode.png";
import anythingllmIconUrl from "@/vendor/tokentracker/assets/anythingllm.svg";
import devinIconUrl from "@/vendor/tokentracker/assets/devin.svg";
import dotsIconUrl from "@/vendor/tokentracker/assets/dots.png";
import lmstudioIconUrl from "@/vendor/tokentracker/assets/lmstudio.svg";
import ompIconUrl from "@/vendor/tokentracker/assets/omp.svg";
import openclawIconUrl from "@/vendor/tokentracker/assets/openclaw.svg";
import reasonixIconUrl from "@/vendor/tokentracker/assets/reasonix.png";
import unslothIconUrl from "@/vendor/tokentracker/assets/unsloth.svg";
import codebuddyIconUrl from "../../../../../../native/AgentRouterTray/Sources/AgentRouterTray/Resources/brand-logos/codebuddy.svg";
import hermesIconUrl from "../../../../../../native/AgentRouterTray/Sources/AgentRouterTray/Resources/brand-logos/hermes.svg";

const breakdownOtherColor = "#8e8e93";

type BreakdownBrandIcon = {
  className?: string;
  icon: string;
  match: RegExp;
};

// Model/brand/client detection by name fragment, covering gateway presets and
// local usage collectors. Specific client names come before broader model families.
// Pi comes first: its sources carry the routed provider (pi-github-copilot,
// pi-openai-codex) and must not take that provider's brand.
const breakdownBrandIcons: BreakdownBrandIcon[] = [
  { icon: ompIconUrl, match: /oh[- ]?my[- ]?pi|\bomp\b/i },
  { icon: piIconUrl, match: /^pi(?:[\s·_-]|$)|\bpi\b/i },
  { icon: localAccountIcons.antigravity.url, match: /antigravity/i },
  { icon: codexIconUrl, match: /codex|every[- ]?code/i },
  { icon: claudeCodeIconUrl, match: /claude[- ]?code/i },
  { icon: xiaomiMimoIconUrl, match: /mimo|xiaomi/i },
  { icon: zcodeIconUrl, match: /zcode/i },
  { className: "dark:invert", icon: cursorIconUrl, match: /cursor/i },
  { className: "dark:invert", icon: localAccountIcons.copilot.url, match: /copilot/i },
  { icon: openCodeIconUrl, match: /open[- ]?code/i },
  { icon: openclawIconUrl, match: /open[- ]?claw/i },
  { icon: localAccountIcons.qoderCn.url, match: /qoder[- ]?cn/i },
  { className: "dark:invert", icon: localAccountIcons.qoder.url, match: /qoder/i },
  { className: "dark:invert", icon: localAccountIcons.kiro.url, match: /kiro/i },
  { className: "dark:invert", icon: hermesIconUrl, match: /hermes/i },
  { icon: workbuddyIconUrl, match: /work[- ]?buddy/i },
  { icon: codebuddyIconUrl, match: /code[- ]?buddy/i },
  { icon: kiloIconUrl, match: /kilo[- ]?code|kilo[- ]?cli|\bkilo\b/i },
  { icon: lmstudioIconUrl, match: /lm[- ]?studio/i },
  { icon: acodeIconUrl, match: /astudio|\bacode\b/i },
  { icon: localAccountIcons.commandCode.url, match: /command[- ]?code/i },
  { className: "dark:invert", icon: devinIconUrl, match: /devin/i },
  { icon: reasonixIconUrl, match: /reasonix/i },
  { icon: unslothIconUrl, match: /unsloth/i },
  { className: "brightness-0 dark:brightness-100", icon: anythingllmIconUrl, match: /anything[- ]?llm/i },
  { className: "dark:invert", icon: dotsIconUrl, match: /\bdots\b/i },
  { icon: localAccountIcons.codingPlan.url, match: /volcano[- ]?ark|doubao|ark[- ]?(coding|agent)[- ]?plan/i },
  { icon: anthropicIconUrl, match: /claude|anthropic/i },
  { icon: openaiIconUrl, match: /\bgpt\b|\bo[134]\b|openai|dall/i },
  { icon: deepseekIconUrl, match: /deepseek|\bdsh\b/i },
  { icon: zhipuIconUrl, match: /glm|zhipu|chatglm/i },
  { icon: geminiIconUrl, match: /gemini|\bgemini\b|google/i },
  { icon: grokIconUrl, match: /grok|xai/i },
  { icon: moonshotIconUrl, match: /kimi|moonshot/i },
  { icon: bailianIconUrl, match: /qwen|qwq|bailian|tongyi/i },
  { icon: minimaxIconUrl, match: /minimax|abab/i },
  { icon: mistralIconUrl, match: /mistral|mixtral|codestral/i },
  { icon: nvidiaIconUrl, match: /nvidia|nemotron/i },
  { icon: siliconflowIconUrl, match: /siliconflow/i },
  { icon: openrouterIconUrl, match: /openrouter/i },
];

const breakdownInlineProviderIcons: Array<{ match: RegExp; provider: string }> = [
  { match: /roo[- ]?code|\broocode\b/i, provider: "ROOCODE" },
  { match: /\bzed\b/i, provider: "ZED" },
  { match: /\bgoose\b/i, provider: "GOOSE" },
  { match: /\bdroid\b/i, provider: "DROID" },
  { match: /\bcraft\b/i, provider: "CRAFT" },
  { match: /\btrae\b/i, provider: "TRAE-CN" },
];

// Prime Agent sources also carry the routed provider; without a Prime Agent
// logo they keep the letter badge instead of borrowing that provider's brand.
const routedClientPrefix = /^prime[- _]?agent(?:[\s·_-]|$)/i;

function breakdownBrandIcon(label: string): BreakdownBrandIcon | undefined {
  if (routedClientPrefix.test(label)) return undefined;
  return breakdownBrandIcons.find((entry) => entry.match.test(label));
}

function breakdownInlineProvider(label: string): string | undefined {
  return breakdownInlineProviderIcons.find((entry) => entry.match.test(label))?.provider;
}

export function breakdownBrandIconUrl(label: string): string {
  return breakdownBrandIcon(label)?.icon ?? "";
}

function breakdownColor(
  label: string,
  translate: (value: string) => string,
): string {
  return label === translate("Other")
    ? breakdownOtherColor
    : getModelColor(label);
}

function BreakdownIconBadge({
  color,
  iconClassName,
  iconUrl,
  label,
  providerIcon,
}: {
  color: string;
  iconClassName?: string;
  iconUrl: string;
  label: string;
  providerIcon?: string;
}) {
  if (iconUrl) {
    return (
      <span
        aria-hidden="true"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-background p-1 transition-transform duration-150 group-hover:scale-105"
      >
        <img
          alt=""
          className={cn("h-full w-full object-contain", iconClassName)}
          draggable={false}
          src={iconUrl}
        />
      </span>
    );
  }
  if (providerIcon) {
    return (
      <span
        aria-hidden="true"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-background p-1 text-foreground transition-transform duration-150 group-hover:scale-105"
      >
        <ProviderIcon className="h-full w-full" provider={providerIcon} size={18} />
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-label font-semibold uppercase transition-transform duration-150 group-hover:scale-105"
      style={{ backgroundColor: `${color}1f`, color }}
    >
      {label.trim().slice(0, 1) || "?"}
    </span>
  );
}

function analysisDisplayLabel(
  kind: "client" | "model" | "provider",
  row: UsageComparisonRow,
): string {
  if (kind === "provider") {
    return row.provider && row.provider !== "unknown"
      ? row.provider
      : row.label;
  }
  if (kind === "model") {
    return row.model && row.model !== "unknown" ? row.model : row.label;
  }
  // Client rows must not borrow provider/model names; callers filter out rows
  // without client attribution, and the label fallback is the raw client value.
  return row.client && row.client !== "unknown" ? row.client : row.label;
}

// Events without client attribution (e.g. captured before the client column
// existed) have no real client to rank; keep them out of the client analysis
// instead of showing them as an "unknown" bucket. They still count in totals,
// trend, and provider breakdowns.
function hasClientAttribution(row: UsageComparisonRow): boolean {
  return Boolean(row.client && row.client !== "unknown");
}

// The store groups rows by (provider, model), so the same display name can
// arrive several times — routed via different providers, connectors, or
// credentials. Collapse onto one row per display label before ranking.
function collapseAnalysisDisplayRows(
  kind: "client" | "model" | "provider",
  rows: UsageComparisonRow[],
): UsageComparisonRow[] {
  const grouped = new Map<string, UsageComparisonRow>();
  for (const row of rows) {
    const label = analysisDisplayLabel(kind, row);
    const existing = grouped.get(label);
    if (existing) {
      existing.cacheTokens += row.cacheTokens || 0;
      existing.costUsd += row.costUsd || 0;
      existing.inputTokens += row.inputTokens || 0;
      existing.outputTokens += row.outputTokens || 0;
      existing.requestCount += row.requestCount || 0;
      existing.totalTokens += row.totalTokens || 0;
      existing.cacheRatio =
        existing.inputTokens + existing.cacheTokens > 0
          ? existing.cacheTokens / (existing.inputTokens + existing.cacheTokens)
          : 0;
      continue;
    }
    grouped.set(label, { ...row, key: `${kind}:${label}`, label });
  }
  return [...grouped.values()].sort(
    (left, right) => (right.totalTokens || 0) - (left.totalTokens || 0),
  );
}

export function OverviewBreakdowns({
  usageStats,
}: {
  providers: GatewayProviderConfig[];
  usageStats: UsageStatsSnapshot;
}) {
  const t = useAppText();
  const [expanded, setExpanded] = useState(false);
  const modelRows = collapseAnalysisDisplayRows(
    "model",
    usageStats.models ?? [],
  ).filter((row) => row.totalTokens > 0 || row.costUsd > 0);
  const clients = collapseAnalysisDisplayRows(
    "client",
    (usageStats.clientModels ?? []).filter(hasClientAttribution),
  );
  const total = usageStats.totals.totalTokens;
  return (
    <div className="grid gap-x-6 gap-y-10 lg:grid-cols-[1.3fr_1fr]">
      <section className="flex min-w-0 flex-col">
        <SectionHeader title={t("Model usage")}>
          <span className="shrink-0 text-caption tabular-nums text-muted-foreground">
            {modelRows.length} {t("Models")}
          </span>
        </SectionHeader>
        {modelRows.length ? (
          <div className={cn(groupClassName, "flex-1 overflow-x-auto")}>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th className="py-2.5 pl-4 text-left font-normal">{t("Model")}</th>
                  <th className="py-2.5 text-right font-normal">Token</th>
                  <th className="py-2.5 text-right font-normal">
                    {t("Estimated cost")}
                  </th>
                  <th className="py-2.5 pr-4 text-right font-normal">{t("Share")}</th>
                </tr>
              </thead>
              <tbody>
                {(expanded ? modelRows : modelRows.slice(0, 5)).map((row) => {
                  const brandIcon = breakdownBrandIcon(row.label);
                  return (
                  <tr key={row.key} className="border-t border-border/50">
                    <td className="max-w-[220px] py-3 pl-4 pr-3">
                      <div className="flex items-center gap-2">
                        <BreakdownIconBadge
                          color={breakdownColor(row.label, t)}
                          iconClassName={brandIcon?.className}
                          iconUrl={brandIcon?.icon ?? ""}
                          label={row.label}
                          providerIcon={brandIcon ? undefined : breakdownInlineProvider(row.label)}
                        />
                        <span className="truncate" title={row.label}>
                          {row.label}
                        </span>
                      </div>
                    </td>
                    <td
                      className="text-right tabular-nums"
                      title={row.totalTokens.toLocaleString()}
                    >
                      {formatCompactNumber(row.totalTokens)}
                    </td>
                    <td className="text-right tabular-nums">
                      {formatUsdCost(row.costUsd)}
                    </td>
                    <td className="pr-4 text-right tabular-nums text-muted-foreground">
                      {total ? ((row.totalTokens / total) * 100).toFixed(1) : 0}
                      %
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
            {modelRows.length > 5 ? (
              <Button
                onClick={() => setExpanded(!expanded)}
                className="w-full border-t border-border/50 px-4 py-2.5 text-left text-xs text-primary"
                unstyled
              >
                {t(expanded ? "Show less" : "Show all")}
              </Button>
            ) : null}
          </div>
        ) : (
          <p className={noticeClassName}>
            {t("No model usage yet")}
          </p>
        )}
      </section>
      <section className="flex min-w-0 flex-col">
        <SectionHeader title={t("Client activity")} />
        <div className={cn(groupClassName, "flex-1 divide-y divide-border/50")}>
          {clients.map((row) => {
            const brandIcon = breakdownBrandIcon(row.label);
            return (
            <div className="px-4 py-3" key={row.key}>
              <div className="flex items-center gap-3">
                <BreakdownIconBadge
                  color={breakdownColor(row.label, t)}
                  iconClassName={brandIcon?.className}
                  iconUrl={brandIcon?.icon ?? ""}
                  label={row.label}
                  providerIcon={brandIcon ? undefined : breakdownInlineProvider(row.label)}
                />
                <span className="flex-1 text-sm font-medium">{row.label}</span>
                <span
                  className="text-sm font-semibold tabular-nums"
                  title={row.totalTokens.toLocaleString()}
                >
                  {formatCompactNumber(row.totalTokens)}
                </span>
                <span className="w-12 text-right text-xs tabular-nums text-muted-foreground">
                  {total ? ((row.totalTokens / total) * 100).toFixed(1) : 0}%
                </span>
              </div>
              <div className="ml-10 mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full transition-all duration-slow ease-out"
                  style={{
                    backgroundColor: breakdownColor(row.label, t),
                    width: `${total ? (row.totalTokens / total) * 100 : 0}%`,
                  }}
                />
              </div>
            </div>
            );
          })}
          {!clients.length ? (
            <p className="px-4 py-3 text-body text-muted-foreground">
              {t("No client usage yet")}
            </p>
          ) : null}
        </div>
      </section>
    </div>
  );
}
