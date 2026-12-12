import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { formatCodexResetCardExpiry, formatCodexResetCardNumber } from "@agentrouter/ui/pages/home/components/overview-accounts.tsx";
import { OverviewStatisticsResetDialog, OverviewView } from "@agentrouter/ui/pages/home/components/overview.tsx";
import { breakdownBrandIconUrl, OverviewBreakdowns } from "@agentrouter/ui/pages/home/components/overview-breakdown.tsx";
import { ProviderIcon } from "@agentrouter/ui/vendor/tokentracker/ui/dashboard/components/ProviderIcon.jsx";
import { adaptSeriesToTrendRows, overviewTrendFromTo } from "@agentrouter/ui/pages/home/components/overview-trend.tsx";
import { completeTrendPoints, trendAxisTicks } from "@agentrouter/ui/pages/home/components/usage-trend-line.tsx";
import { AppI18nContext, appCopy } from "@agentrouter/ui/pages/home/shared/i18n.tsx";
import { parseStatusBucketDate } from "@agentrouter/ui/pages/home/shared/controls.tsx";
import { formatProviderAccountMeterValue, providerAccountMeterDetailValidityProgress, providerAccountProgressClass } from "@agentrouter/ui/pages/home/shared/provider-accounts.ts";
import type { GatewayProviderConfig, ProviderAccountSnapshot } from "@agentrouter/core/contracts/app.ts";
import type { UsageStatsSnapshot } from "@agentrouter/core/contracts/app.ts";
import { accountSnapshots, installBrowserGlobals, usageRow, usageStats } from "../fixtures/index.ts";

installBrowserGlobals();

function renderOverview(patch: {
  onConfigureProviderAccounts?: () => void;
  providerAccounts?: ProviderAccountSnapshot[];
  usageProviders?: GatewayProviderConfig[];
  usageRange?: UsageStatsSnapshot["range"];
  usageStats?: UsageStatsSnapshot;
} = {}) {
  return renderToStaticMarkup(
    <OverviewView
      onConfigureProviderAccounts={patch.onConfigureProviderAccounts}
      providerAccounts={patch.providerAccounts ?? accountSnapshots()}
      refreshProviderAccounts={() => undefined}
      setUsageRange={() => undefined}
      usageFilters={{
        modelFilter: "",
        providerFilter: "",
        providers: patch.usageProviders ?? [],
        setModelFilter: () => undefined,
        setProviderFilter: () => undefined
      }}
      usageRange={patch.usageRange ?? "7d"}
      usageStats={patch.usageStats ?? usageStats("7d")}
    />
  );
}

test("OverviewView separates local usage from gateway monitoring", () => {
  const html = renderOverview();
  for (const label of ["Overview", "Model usage", "Client activity", "Account Balance", "Gateway requests"]) assert.ok(html.includes(label));
  assert.doesNotMatch(html, /All providers|Provider Analysis|System status/);
  assert.ok(html.indexOf("Usage Trend") < html.indexOf("Model usage"));
  assert.ok(html.indexOf("Client activity") < html.indexOf("Account Balance"));
  for (const label of ["Recorded turns", "Total tokens", "Estimated cost", "Cached input share"]) assert.ok(html.includes(label));
  assert.match(html, /128/);
  assert.match(html, /\$1\.23/);
});

test("OverviewView renders the range filter as flat tabs with one active option", () => {
  const html = renderOverview({ usageRange: "7d" });

  assert.doesNotMatch(html, />Today</);
  assert.match(html, />24h</);
  assert.match(html, />7d</);
  assert.match(html, />30d</);
  assert.match(html, />All</);
  assert.match(html, />Custom</);
  const active = html.match(/aria-selected="true"/g) ?? [];
  assert.equal(active.length, 1);
  assert.match(html, /bg-oai-gray-100/);
  assert.doesNotMatch(html, /overview-segmented/);
  // The model filter sits in the header toolbar, before the range tabs.
  assert.match(html, /<h1[^>]*>Overview<\/h1>[\s\S]*aria-label="Model"[\s\S]*role="tablist"/);
});

test("OverviewView marks the All tab active for all-time usage", () => {
  const html = renderOverview({ usageRange: "all" });

  const activeTab = html.match(/aria-selected="true"[^>]*>\s*([A-Za-z\d]+)\s*</);
  assert.equal(activeTab?.[1], "All");
});

test("OverviewView keeps the reset statistics action as a discreet icon button", () => {
  const html = renderOverview();

  const labels = html.match(/aria-label="Reset gateway statistics"/g) ?? [];
  assert.equal(labels.length, 1);
  assert.match(html, /title="Reset gateway statistics"/);
});

test("OverviewView renders flat account balance rows", () => {
  const html = renderOverview();

  assert.match(html, /divide-y/);
  assert.match(html, /openai \/ Primary Key/);
  assert.match(html, /anthropic \/ Secondary Key/);
  assert.match(html, /5h quota/);
  assert.match(html, /Cash balance/);
  assert.doesNotMatch(html, /overview-account-bento/);
  assert.doesNotMatch(html, /data-provider-account-grid/);
  assert.doesNotMatch(html, /data-provider-account-sortable-id/);
  assert.doesNotMatch(html, /row-span-/);
  assert.doesNotMatch(html, /grid-flow-dense/);
  assert.doesNotMatch(html, /auto-rows-fr/);
});

test("OverviewView no longer exposes widget customization", () => {
  const html = renderOverview();

  assert.doesNotMatch(html, /Edit widgets/);
  assert.doesNotMatch(html, /Reset layout/);
  assert.doesNotMatch(html, /overview-widget/);
  assert.doesNotMatch(html, /data-overview-widget/);
  assert.doesNotMatch(html, /Component properties/);
  assert.doesNotMatch(html, /No widgets configured/);
  assert.doesNotMatch(html, /data-account-card-drag-handle/);
  assert.doesNotMatch(html, /data-account-card-resize-handle/);
});

test("OverviewView no longer renders share cards", () => {
  const html = renderOverview();

  assert.doesNotMatch(html, /Save image/);
  assert.doesNotMatch(html, /AI Usage Wrapped/);
  assert.doesNotMatch(html, /AgentRouter Route Map/);
  assert.doesNotMatch(html, /Model Leaderboard/);
  assert.doesNotMatch(html, /AI Fuel Cockpit/);
  assert.doesNotMatch(html, /Token Calendar Poster/);
  assert.doesNotMatch(html, /Spend Receipt/);
});

test("OverviewView shows the empty state without usage data", () => {
  const html = renderOverview({ usageStats: usageStats("7d", { clientModels: [], models: [], providerModels: [], series: [], totals: {
    avgDurationMs: 0,
    cacheRatio: 0,
    cacheTokens: 0,
    costUsd: 0,
    errorCount: 0,
    inputTokens: 0,
    outputTokens: 0,
    requestCount: 0,
    successRate: 0,
    totalTokens: 0
  } }) });

  assert.match(html, /Recorded turns/);
  assert.match(html, /No model usage yet/);
  assert.match(html, /No client usage yet/);
  assert.doesNotMatch(html, /Provider Analysis/);
  assert.doesNotMatch(html, /border-l-2 border-emerald-500/);
});

test("OverviewBreakdowns translates empty model usage in Chinese", () => {
  const html = renderToStaticMarkup(
    <AppI18nContext.Provider value={appCopy.zh}>
      <OverviewBreakdowns
        providers={[]}
        usageStats={usageStats("7d", { clientModels: [], models: [], providerModels: [] })}
      />
    </AppI18nContext.Provider>
  );

  assert.match(html, /暂无模型用量/);
  assert.doesNotMatch(html, /No model usage yet/);
  assert.match(html, /暂无客户端用量/);
  assert.doesNotMatch(html, /供应商分析/);
});

test("OverviewView keeps Chinese token copy as Token", () => {
  const html = renderToStaticMarkup(
    <AppI18nContext.Provider value={appCopy.zh}>
      <OverviewView
        providerAccounts={accountSnapshots()}
        refreshProviderAccounts={() => undefined}
        setUsageRange={() => undefined}
        usageRange="7d"
        usageStats={usageStats("7d")}
      />
    </AppI18nContext.Provider>
  );

  assert.match(html, /总 Token/);
  assert.doesNotMatch(html, /令牌/);
  assert.match(html, /概览/);
});

test("OverviewStatisticsResetDialog warns before deleting statistics", () => {
  const html = renderToStaticMarkup(
    <OverviewStatisticsResetDialog
      error=""
      open
      onClose={() => undefined}
      onConfirm={() => undefined}
    />
  );

  assert.match(html, /Reset gateway statistics/);
  assert.match(html, /Reset gateway statistics\?/);
  assert.match(html, /Gateway statistics data will be deleted and cannot be recovered\./);
  assert.match(html, /Local usage, session files, request logs and configuration are not deleted\./);
  assert.match(html, />Cancel<\/button>/);
  assert.match(html, />Reset<\/button>/);
});

test("OverviewStatisticsResetDialog renders Chinese warning copy", () => {
  const html = renderToStaticMarkup(
    <AppI18nContext.Provider value={appCopy.zh}>
      <OverviewStatisticsResetDialog
        error=""
        open
        onClose={() => undefined}
        onConfirm={() => undefined}
      />
    </AppI18nContext.Provider>
  );

  assert.match(html, /重置网关统计/);
  assert.match(html, /要重置网关统计数据吗？/);
  assert.match(html, /网关统计数据将被删除且无法恢复。/);
  assert.match(html, /本地用量、会话文件、请求日志和配置不会被删除。/);
  assert.match(html, />取消<\/button>/);
  assert.match(html, />重置<\/button>/);
});

test("overview status dates accept ISO usage buckets", () => {
  assert.equal(parseStatusBucketDate("2026-06-20T00:00:00.000Z")?.toISOString(), "2026-06-20T00:00:00.000Z");
});

test("OverviewView renders provider logos in account balance rows", () => {
  const providers: GatewayProviderConfig[] = [
    { icon: "https://cdn.example.test/openai.png", models: ["gpt-4.1"], name: "openai" },
    { icon: "https://cdn.example.test/anthropic.png", models: ["claude-sonnet"], name: "anthropic" }
  ];

  const html = renderOverview({ usageProviders: providers });

  assert.match(html, /src="https:\/\/cdn\.example\.test\/openai\.png"/);
  assert.match(html, /src="https:\/\/cdn\.example\.test\/anthropic\.png"/);
});

test("OverviewView prioritizes Codex manual resets before folded balance meters", () => {
  const resetAt = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();
  const resetEffectiveAt = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const codexAccount: ProviderAccountSnapshot = {
    meters: [
      {
        id: "codex_primary_quota",
        kind: "quota",
        label: "Primary quota",
        limit: 100,
        remaining: 96,
        resetAt,
        unit: "%",
        window: "primary"
      },
      {
        id: "codex_secondary_quota",
        kind: "quota",
        label: "Secondary quota",
        limit: 100,
        remaining: 68,
        resetAt,
        unit: "%",
        window: "secondary"
      },
      {
        id: "codex_individual_limit",
        kind: "quota",
        label: "Individual limit",
        limit: 100,
        remaining: 42,
        resetAt,
        unit: "credits",
        window: "monthly"
      },
      {
        id: "codex_credit_balance",
        kind: "balance",
        label: "Credit balance",
        remaining: 0,
        unit: "credits"
      },
      {
        id: "codex_manual_resets",
        kind: "requests",
        label: "Manual resets",
        details: [
          {
            description: "Reset all active Codex rate limits.",
            effectiveAt: resetEffectiveAt,
            expiresAt: resetAt,
            id: "reset-1",
            label: "Full reset"
          }
        ],
        remaining: 2,
        resetAt,
        unit: "resets",
        window: "manual-reset"
      }
    ],
    provider: "Codex API",
    source: "http-json",
    status: "ok",
    updatedAt: new Date().toISOString()
  };

  const html = renderOverview({ providerAccounts: [codexAccount] });

  assert.match(html, /Primary quota/);
  assert.match(html, /Secondary quota/);
  assert.match(html, /Manual resets/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /aria-label="Expand Manual resets/);
  assert.doesNotMatch(html, /Effective/);
  assert.doesNotMatch(html, /Expires/);
  assert.doesNotMatch(html, /Full reset/);
  assert.match(html, /expires in/);
  assert.match(html, /2 resets/);
  assert.doesNotMatch(html, /Credit balance/);
});

test("OverviewView does not render an outer progress bar for Codex manual resets", () => {
  const resetAt = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();
  const resetEffectiveAt = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const codexAccount: ProviderAccountSnapshot = {
    meters: [
      {
        id: "codex_manual_resets",
        kind: "requests",
        label: "Manual resets",
        details: [
          {
            effectiveAt: resetEffectiveAt,
            expiresAt: resetAt,
            id: "reset-1",
            label: "Full reset"
          }
        ],
        remaining: 2,
        resetAt,
        unit: "resets",
        window: "manual-reset"
      }
    ],
    provider: "Codex API",
    source: "http-json",
    status: "ok",
    updatedAt: new Date().toISOString()
  };

  const html = renderOverview({
    providerAccounts: [codexAccount],
    usageStats: usageStats("7d", { clientModels: [], models: [], providerModels: [] })
  });

  assert.match(html, /Manual resets/);
  assert.match(html, /aria-expanded="false"/);
  assert.doesNotMatch(html, /style="width:(?!100%)[^"]*%/);
  assert.doesNotMatch(html, /Full reset/);
});

test("provider account meter values localize textual units", () => {
  const value = formatProviderAccountMeterValue(
    {
      id: "codex_manual_resets",
      kind: "requests",
      label: "Manual resets",
      remaining: 0,
      unit: "resets"
    },
    (unit) => appCopy.zh.text[unit] ?? unit
  );

  assert.equal(value, `0 ${appCopy.zh.text.resets}`);
});

test("provider account reset credit detail progress uses each validity window", () => {
  const effectiveAt = "2026-07-01T00:00:00.000Z";
  const expiresAt = "2026-07-11T00:00:00.000Z";

  assert.equal(providerAccountMeterDetailValidityProgress({
    effectiveAt,
    expiresAt
  }, Date.parse("2026-07-06T00:00:00.000Z")), 50);
  assert.equal(providerAccountMeterDetailValidityProgress({
    effectiveAt,
    expiresAt
  }, Date.parse("2026-06-30T00:00:00.000Z")), 100);
  assert.equal(providerAccountMeterDetailValidityProgress({
    effectiveAt,
    expiresAt
  }, Date.parse("2026-07-12T00:00:00.000Z")), 0);
  assert.equal(providerAccountMeterDetailValidityProgress({
    effectiveAt: expiresAt,
    expiresAt
  }, Date.parse("2026-07-06T00:00:00.000Z")), undefined);
});

test("Codex reset cards format the credit id and expiry like card data", () => {
  assert.deepEqual(formatCodexResetCardNumber("reset-root-1"), ["rese", "t-ro", "ot-1"]);
  assert.equal(formatCodexResetCardExpiry("2026-08-02T00:00:00Z"), "08/02");
  assert.equal(formatCodexResetCardExpiry("not-a-date"), "--/--");
});

test("overview trend adapter carries model breakdown and request counts", () => {
  const rows = adaptSeriesToTrendRows(
    [
      {
        avgDurationMs: 0,
        bucket: "2026-09-17T10:00:00.000Z",
        cacheRatio: 0,
        cacheTokens: 0,
        costUsd: 0.5,
        errorCount: 0,
        inputTokens: 10,
        label: "9/17",
        models: { "gpt-5.6-sol": 700, "glm-5.3": 300 },
        outputTokens: 20,
        requestCount: 4,
        successRate: 1,
        totalTokens: 1000
      },
      {
        avgDurationMs: 0,
        bucket: "2026-09-17T11:00:00.000Z",
        cacheRatio: 0,
        cacheTokens: 0,
        costUsd: 0.25,
        errorCount: 0,
        inputTokens: 5,
        label: "9/17",
        models: { "gpt-5.6-sol": 200 },
        outputTokens: 10,
        requestCount: 2,
        successRate: 1,
        totalTokens: 500
      }
    ],
    true
  );

  assert.equal(rows.length, 2);
  assert.equal(rows[0].billable_total_tokens, 1000);
  assert.equal(rows[0].recorded_turns, 4);
  assert.deepEqual(rows[0].models, { "gpt-5.6-sol": 700, "glm-5.3": 300 });
  assert.equal(rows[1].recorded_turns, 2);
  assert.equal(rows[1].models && (rows[1].models as Record<string, number>)["gpt-5.6-sol"], 200);
});

test("OverviewBreakdowns merges model rows that share a display name", () => {
  const stats = usageStats("30d", {
    models: [
      usageRow("m1", "glm-5.3-flash", { model: "glm-5.3-flash", provider: "WorkGLM", requestCount: 768, totalTokens: 215368252 }),
      usageRow("m2", "glm-5.3-flash", { model: "glm-5.3-flash", provider: "WorkGLM", requestCount: 144, totalTokens: 28255705 }),
      usageRow("m3", "glm-5.3", { model: "glm-5.3", provider: "WorkGLM", requestCount: 544, totalTokens: 125432678 })
    ]
  });
  const html = renderToStaticMarkup(
    <AppI18nContext.Provider value={appCopy.en}>
      <OverviewBreakdowns providers={[]} usageStats={stats} />
    </AppI18nContext.Provider>
  );

  const occurrences = html.match(/title="glm-5\.3-flash"/g) ?? [];
  assert.equal(occurrences.length, 1, "duplicate display names must collapse to one row");
  assert.match(html, /243,623,957/);
});

test("overview breakdown resolves the Cursor brand icon for local Cursor rows", () => {
  assert.match(breakdownBrandIconUrl("Cursor"), /cursor/i);
  assert.match(breakdownBrandIconUrl("cursor-grok-4.6-medium"), /cursor/i);
});

test("OverviewBreakdowns hides client rows without client attribution", () => {
  const stats = usageStats("30d", {
    clientModels: [
      usageRow("c1", "unknown", { client: "unknown", provider: "公司API", requestCount: 12, totalTokens: 4800 }),
      usageRow("c2", "unknown", { client: "unknown", provider: "WorkOpenAI", requestCount: 5, totalTokens: 1200 }),
      usageRow("c3", "Claude", { client: "Claude", provider: "WorkOpenAI", requestCount: 3, totalTokens: 900 })
    ],
    providerModels: [
      usageRow("p1", "公司API", { model: "glm-5.3", provider: "公司API", requestCount: 12, totalTokens: 4800 })
    ]
  });
  const html = renderToStaticMarkup(
    <AppI18nContext.Provider value={appCopy.en}>
      <OverviewBreakdowns providers={[]} usageStats={stats} />
    </AppI18nContext.Provider>
  );

  const clientSection = html.slice(html.indexOf("Client activity"));
  assert.match(clientSection, /Claude/);
  assert.doesNotMatch(clientSection, /Unknown client/, "unattributed rows must not render as an unknown bucket");
  assert.doesNotMatch(clientSection, /公司API/, "client rows must not borrow provider names");
  assert.doesNotMatch(clientSection, /WorkOpenAI/, "client rows must not borrow provider names");
  assert.doesNotMatch(html, /Provider Analysis/);
});

test("Overview keeps statistics visible while local collection refreshes", () => {
  const snapshot = usageStats("7d");
  const html = renderOverview({ usageStats: { ...snapshot, localCollectionState: "loading" } });
  assert.match(html, /Updating local usage/);
  assert.match(html, /animate-spin/);
  assert.match(html, /Total tokens/);
  const ready = renderOverview({ usageStats: { ...snapshot, localCollectionState: "ready" } });
  assert.doesNotMatch(ready, /Updating local usage/);
  const failed = renderOverview({ usageStats: { ...snapshot, localCollectionState: "error" } });
  assert.match(failed, /Showing saved data/);
});


test("overview trend scale uses a short even axis that covers the peak", () => {
  assert.deepEqual(trendAxisTicks(30_000_000, 2), [0, 15_000_000, 30_000_000]);
  assert.deepEqual(trendAxisTicks(28_000_000, 2), [0, 15_000_000, 30_000_000]);
  assert.deepEqual(trendAxisTicks(30_000_000, 4), [0, 10_000_000, 20_000_000, 30_000_000]);
  assert.deepEqual(trendAxisTicks(0, 2), [0]);
  assert.deepEqual(trendAxisTicks(Number.NaN, 2), [0]);
  assert.deepEqual(trendAxisTicks(1, 2), [0, 1]);
  assert.deepEqual(trendAxisTicks(1, 4), [0, 1]);
  const small = trendAxisTicks(3, 4);
  assert.deepEqual(small, [...new Set(small)]);
  assert.ok(small[small.length - 1] >= 3);
});

test("overview Today axis ends this hour while 24h retains yesterday's date", () => {
  const now = new Date(2026, 8, 30, 10, 35);
  assert.deepEqual(overviewTrendFromTo([], "today", now), {from:"2026-09-30T00:00:00",to:"2026-09-30T10:00:00"});
  assert.deepEqual(overviewTrendFromTo([], "24h", now), {from:"2026-09-29T10:00:00",to:"2026-09-30T10:00:00"});
  const base = {avgDurationMs:0,cacheRatio:0,cacheTokens:0,costUsd:0,errorCount:0,inputTokens:0,label:"",outputTokens:0,requestCount:1,successRate:1};
  const rows = adaptSeriesToTrendRows([
    {...base,bucket:"2026-09-29 10:00",totalTokens:100},
    {...base,bucket:"2026-09-30 10:00",totalTokens:200},
  ], true);
  assert.deepEqual(rows.map(row=>[row.hour,row.total_tokens]), [["2026-09-29T10:00:00",100],["2026-09-30T10:00:00",200]]);
  const todayPoints = completeTrendPoints(rows, "day", "2026-09-30T00:00:00", "2026-09-30T10:00:00");
  assert.equal(todayPoints.length, 11);
  assert.equal(todayPoints[0].label, "00:00");
  assert.equal(todayPoints[10].label, "10:00");
  assert.equal(todayPoints[10].tokens, 200);
  const rolling = completeTrendPoints(rows, "day", "2026-09-29T10:00:00", "2026-09-30T10:00:00");
  assert.equal(rolling.length, 25);
  assert.equal(rolling[0].label, "10:00");
  assert.equal(rolling[0].tokens, 100);
  assert.equal(rolling[14].label, "30日 00:00");
  assert.equal(rolling[24].label, "30日 10:00");
  assert.equal(rolling[24].tokens, 200);
  assert.equal(new Set(rolling.map((point) => point.label)).size, rolling.length);
  const acrossMonths = completeTrendPoints([], "day", "2026-09-30T22:00:00", "2026-10-01T22:00:00");
  assert.equal(acrossMonths[2].label, "10月1日 00:00");
  assert.equal(acrossMonths[acrossMonths.length - 1].label, "10月1日 22:00");
});

test('local subscription accounts show all four Cursor quotas without internal credential IDs', () => {
  const html = renderOverview({providerAccounts:[{provider:'Cursor',localSource:'cursor',displayName:'Cursor Pro',credentialId:'local-subscription',source:'standard',status:'ok',updatedAt:'2026-09-30T00:00:00Z',meters:['Plan','Auto','API','Grok bot'].map((label,i)=>({id:String(i),label,kind:'quota',unit:'%',remaining:99,limit:100}))}]});
  assert.match(html,/Cursor Pro/);assert.match(html,/Grok (机器人|bot)/);assert.doesNotMatch(html,/Cursor \/ local-subscription/);
});


test('overview omits failed local logins without quota, but retains saved quota and configured-provider errors', () => {
  const base = {credentialId:'local-subscription',source:'standard',status:'error',updatedAt:'2026-09-30T00:00:00Z',meters:[]};
  const html = renderOverview({providerAccounts:[
    {...base,provider:'Claude Code',localSource:'claude',message:'Claude token expired'},
    {...base,provider:'Antigravity',localSource:'antigravity',message:'Cannot clone object of unsupported type.'},
    {...base,provider:'Grok Bot',localSource:'grokbot',message:'Showing saved quota.',meters:[{id:'weekly',label:'Weekly',kind:'quota',unit:'%',remaining:95,limit:100}]},
    {...base,provider:'Configured provider',message:'Provider request failed'},
  ]});
  assert.doesNotMatch(html,/Claude Code|Claude token expired|Antigravity|Cannot clone/);
  assert.match(html,/Grok Bot/);
  assert.match(html,/Configured provider/);
});


test("all supported local subscriptions render bundled logos, including Copilot plans", () => {
  for (const localSource of ["claude", "codex", "cursor", "grokbot", "grok", "copilot", "zcode", "kimi", "gemini", "kiro", "antigravity", "opencodeGo", "commandCode", "qoder", "qoderCn", "codingPlan", "agentPlan"]) {
    const html = renderOverview({ providerAccounts: [{
      provider: localSource === "copilot" ? "GitHub Copilot" : localSource,
      displayName: localSource === "copilot" ? "GitHub Copilot Individual" : localSource,
      localSource, credentialId: "local-subscription", source: "standard", status: "ok",
      updatedAt: "2026-09-30T00:00:00Z",
      meters: [{ id: "primary", label: "Quota", kind: "quota", unit: "%", remaining: 90, limit: 100 }]
    }] });
    const accounts = html.slice(html.lastIndexOf("Account Balance"));
    assert.match(accounts, /<img[^>]+src="[^"]+"/, `${localSource} should not fall back to a letter`);
    if (localSource === "copilot") {
      assert.match(accounts, /src="[^"]*copilot[^"]*\.svg"/);
      assert.match(accounts, /dark:invert/);
    }
  }
});


test("overview groups subscriptions before provider balances regardless of refresh status", () => {
  const base = { source: "standard", status: "ok", updatedAt: "2026-09-30T00:00:00Z" } as const;
  const quota = { id: "quota", label: "Quota", kind: "quota", unit: "%", remaining: 90, limit: 100 } as const;
  const balance = { id: "balance", label: "Balance", kind: "balance", unit: "USD", remaining: 100 } as const;
  const accounts: ProviderAccountSnapshot[] = [
    { ...base, provider: "WorkGLM", meters: [balance, { id: "today_cost", label: "Today cost", kind: "quota", unit: "USD", used: 10 }] },
    { ...base, provider: "ZCode", localSource: "zcode", meters: [quota] },
    { ...base, provider: "DeepSeek", status: "error", meters: [balance] },
    { ...base, provider: "Codex", meters: [quota, balance] },
    { ...base, provider: "GitHub Copilot", localSource: "copilot", meters: [quota] },
  ];
  for (const input of [accounts, [...accounts].reverse(), accounts.map(account => ({ ...account, status: "error" as const }))]) {
    const html = renderOverview({ providerAccounts: input });
    const section = html.slice(html.lastIndexOf("Account Balance"));
    const labels = ["Codex", "GitHub Copilot", "ZCode", "DeepSeek", "WorkGLM"];
    const offsets = labels.map(label => section.indexOf(`>${label}</span>`));
    assert.ok(offsets.every(offset => offset >= 0));
    assert.deepEqual([...offsets].sort((a, b) => a - b), offsets);
  }
});


test("account quota colors follow each remaining allowance, not refresh errors", () => {
  const meter = {id:"quota",label:"Quota",kind:"quota" as const,unit:"%",limit:100,remaining:88};
  assert.equal(providerAccountProgressClass(meter), "bg-emerald-500");
  assert.equal(providerAccountProgressClass({...meter,remaining:25}), "bg-amber-500");
  assert.equal(providerAccountProgressClass({...meter,remaining:10}), "bg-red-500");
  const base = accountSnapshots()[0];
  for (const status of ["error", "critical", "warning"] as const) {
    const html = renderOverview({providerAccounts:[{...base,status,meters:[meter,{...meter,id:"low",remaining:5}]}]});
    assert.match(html, /bg-emerald-500[^>]*style="width:88%"/);
    assert.match(html, /bg-red-500[^>]*style="width:5%"/);
  }
});


test("trend bucket identity stays unique across months and years with repeated tick labels", () => {
  const rows = [
    {day:"2026-03-10",total_tokens:18_126_000,total_cost_usd:8.38,recorded_turns:267},
    {day:"2026-09-10",total_tokens:885_027_178,total_cost_usd:195.93,recorded_turns:633},
  ];
  const daily = completeTrendPoints(rows, "month", "2026-03-07", "2026-10-22");
  const march = daily.find(p=>p.bucket==="2026-03-10")!;
  const september = daily.find(p=>p.bucket==="2026-09-10")!;
  assert.equal(march.label, september.label);
  assert.equal(september.tokens, 885_027_178);
  assert.equal(september.row.recorded_turns, 633);
  assert.equal(new Set(daily.map(p=>p.bucket)).size, daily.length);
  const monthly = completeTrendPoints(rows, "total", "2025-03-01", "2026-10-22");
  assert.equal(new Set(monthly.map(p=>p.bucket)).size, monthly.length);
  assert.equal(monthly.find(p=>p.bucket==="2026-09")?.tokens, 885_027_178);
});

test("monthly trend preserves counts, costs and model totals when combining daily rows", () => {
  const rows = [
    {day:"2026-09-01",total_tokens:10,models:{a:8,b:2},recorded_turns:2,total_cost_usd:0.25},
    {day:"2026-09-02",total_tokens:20,models:{a:15,b:5},recorded_turns:3,total_cost_usd:0.75},
  ];
  const [point] = completeTrendPoints(rows, "total", "2026-09-01", "2026-09-30");
  assert.equal(point.tokens,30);
  assert.equal(point.row.recorded_turns,5);
  assert.equal(point.row.total_cost_usd,1);
  assert.deepEqual(point.row.models,{a:23,b:7});
});


test("OverviewBreakdowns omits empty model groups from rows and model count", () => {
  const stats = usageStats("24h", { models: [
    usageRow("empty", "unknown", { model: "unknown", totalTokens: 0, costUsd: 0, requestCount: 0 }),
    usageRow("known-empty", "unused-model", { model: "unused-model", totalTokens: 0, costUsd: 0 }),
    usageRow("active", "active-model", { model: "active-model", totalTokens: 123, costUsd: 0 }),
  ] });
  const html = renderToStaticMarkup(<OverviewBreakdowns providers={[]} usageStats={stats} />);
  assert.doesNotMatch(html, /unknown|unused-model/);
  assert.match(html, /1 Models/);
  assert.match(html, /active-model/);
});

test("OverviewBreakdowns preserves unknown usage and cost-only models", () => {
  const stats = usageStats("24h", { models: [
    usageRow("unknown", "unknown", { model: "unknown", totalTokens: 123, costUsd: 0 }),
    usageRow("cost-only", "cost-only", { model: "cost-only", totalTokens: 0, costUsd: 0.00001 }),
  ] });
  const html = renderToStaticMarkup(<OverviewBreakdowns providers={[]} usageStats={stats} />);
  assert.match(html, /unknown/);
  assert.match(html, /cost-only/);
  assert.match(html, /2 Models/);
});

test("OverviewBreakdowns shows empty state for zero-only model usage", () => {
  const stats = usageStats("24h", { models: [
    usageRow("empty", "unknown", { model: "unknown", totalTokens: 0, costUsd: 0 }),
  ] });
  const html = renderToStaticMarkup(<OverviewBreakdowns providers={[]} usageStats={stats} />);
  assert.match(html, /No model usage yet/);
  assert.match(html, /0 Models/);
  assert.doesNotMatch(html, /unknown/);
});

test("routed Pi and Prime Agent sources never take the routed provider's brand", () => {
  const pi = breakdownBrandIconUrl("pi");
  for (const source of ["pi-github-copilot", "pi-openai-codex", "pi-google-antigravity", "pi-opencode-go", "pi-anthropic"]) {
    assert.equal(breakdownBrandIconUrl(source), pi, source);
  }
  for (const source of ["prime-agent-github-copilot", "prime-agent-openai-codex", "Prime Agent"]) {
    assert.equal(breakdownBrandIconUrl(source), "", source);
  }
  assert.match(breakdownBrandIconUrl("GitHub Copilot"), /copilot/i);
});

test("OverviewBreakdowns renders brand icons for Antigravity and all bundled local clients", () => {
  const imageBackedClients = [
    "Antigravity", "Codex", "Claude Code", "Claude Official", "Claude Science",
    "Cursor", "GitHub Copilot", "OpenCode", "OpenClaw", "Qoder", "Qoder CN",
    "Kiro", "Kiro CLI", "Hermes", "CodeBuddy", "WorkBuddy", "oh-my-pi", "pi",
    "Kilo Code", "LM Studio", "AStudio", "Every Code", "Command Code",
    "Devin", "Reasonix", "Unsloth", "AnythingLLM", "DeepSeek Harness",
    "MiMo", "ZCode", "Grok", "Grok Bot", "Gemini", "Kimi", "Kimi Code",
  ];
  for (const client of imageBackedClients) {
    assert.ok(breakdownBrandIconUrl(client), `${client} should resolve to a bundled brand icon URL`);
  }

  const inlineClients = ["Zed", "Goose", "Droid", "Craft", "Roo Code"];
  const allClients = [...imageBackedClients, ...inlineClients];
  const stats = usageStats("7d", {
    clientModels: allClients.map((client, index) =>
      usageRow(`client-${index}`, client, { client, totalTokens: 1000 - index })
    ),
  });
  const html = renderToStaticMarkup(<OverviewBreakdowns providers={[]} usageStats={stats} />);
  const section = html.slice(html.indexOf("Client activity"));
  assert.match(section, /antigravity[^"]*\.svg/);
  for (const client of inlineClients) {
    assert.ok(section.includes(`>${client}</span>`), `${client} should render in Client activity`);
  }
  const iconCount = (section.match(/<(?:img|svg)\b/g) ?? []).length;
  assert.equal(iconCount, allClients.length, "every supported client should render an img or svg icon instead of a letter fallback");
  assert.match(section, /dark:invert[^>]*src="[^"]*cursor[^"]*\.svg"|src="[^"]*cursor[^"]*\.svg"[^>]*dark:invert/);
});

test("ProviderIcon resolves aliased local sources and dark-mode Devin mark without placeholder", () => {
  for (const source of [
    "ANTIGRAVITY", "KIRO-CLI", "KIMI-CODE", "GROKBOT", "CLAUDE CODE",
    "CLAUDE OFFICIAL", "GITHUB COPILOT", "OH-MY-PI", "DEEPSEEK HARNESS",
    "ROO CODE", "QODER CN", "LM STUDIO", "EVERY CODE", "KILO CODE",
    "ASTUDIO", "COMMAND CODE", "DEVIN", "ZED",
  ]) {
    const html = renderToStaticMarkup(<ProviderIcon provider={source} size={16} />);
    assert.doesNotMatch(html, /stroke-dasharray="3 3"/, `${source} should not render placeholder circle`);
    if (source === "DEVIN") {
      assert.match(html, /dark:invert/);
    }
  }
});
