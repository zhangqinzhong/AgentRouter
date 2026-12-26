// Public pricing API. Replaces the hard-coded MODEL_PRICING table that used
// to live in src/lib/local-api.js. Keeps the same synchronous shape so all
// existing callers (computeRowCost, /functions/* handlers, tests) work
// unchanged after `await ensurePricingLoaded()` is awaited once at startup.

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const curatedOverrides = require("./curated-overrides.json");
const {
  lookupPricing,
  buildLitellmPerMillionMap,
} = require("./matcher");
const { loadLitellmData } = require("./litellm-fetcher");

const ZERO_PRICING = { input: 0, output: 0, cache_read: 0, cache_write: 0 };
const PI_SUBSCRIPTION_SOURCES = new Set([
  "pi-github-copilot",
  "pi-copilot",
  "prime-agent-github-copilot",
  "prime-agent-copilot",
]);
// LM Studio's server logs describe inference served by the local developer
// server (including LM Link). Secure Cloud usage has a separate billing path
// and is not present in these logs.
const LOCAL_INFERENCE_SOURCES = new Set(["lmstudio"]);
// OpenAI long-context pricing depends on a single request's raw input,
// including cached tokens, never a session/day aggregate. Astra supports
// a larger context window; only observed request subsets receive the premium.
const OPENAI_LONG_CONTEXT_INPUT_THRESHOLD = 272_000;
const SOURCES_WITH_AUTHORITATIVE_COST = new Set(["grok"]);
const SEED_SNAPSHOT_PATH = path.resolve(__dirname, "seed-snapshot.json");
const DEEPSEEK_TIME_PRICED_MODELS = [
  "deepseek-v4-flash",
  "deepseek-v4-pro",
];
// Sync seed load. Done at require-time so callers that haven't awaited
// ensurePricingLoaded() (e.g. tests, vite mock startup, edge functions) still
// get LiteLLM-backed pricing instead of all-zero. ensurePricingLoaded() will
// later upgrade this to fresh disk cache or upstream data.
function loadSeedSync() {
  try {
    const raw = fs.readFileSync(SEED_SNAPSHOT_PATH, "utf8");
    const parsed = JSON.parse(raw);
    delete parsed._meta;
    return parsed;
  } catch (e) {
    return {};
  }
}

const seedRaw = loadSeedSync();

const state = {
  loaded: false,
  generation: 0,
  loadingPromise: null,
  revision: 0,
  litellmRawMap: seedRaw, // raw per-token; field shape from LiteLLM JSON
  litellmPerMillionMap: buildLitellmPerMillionMap(seedRaw), // USD/MTok
  source: Object.keys(seedRaw).length ? "seed-snapshot:sync" : null,
  // negativeCache prevents re-walking the LiteLLM map for models we've already
  // determined are unknown. Cleared on every reload.
  negativeCache: new Set(),
  refreshPromise: null,
  refreshOptions: null,
  lastRefreshAttempt: 0,
  fetchedAt: null,
  refreshFailed: false,
};

function defaultCachePath() {
  return path.join(os.homedir(), ".agentrouter/collector", "cache", "pricing.json");
}

async function ensurePricingLoaded(opts = {}) {
  if (state.loaded) return state;
  if (state.loadingPromise) return state.loadingPromise;

  state.loadingPromise = (async () => {
    try {
      const cachePath = opts.cachePath || defaultCachePath();
      const { data, source } = await loadLitellmData({ ...opts, cachePath });
      state.litellmRawMap = data || {};
      state.litellmPerMillionMap = buildLitellmPerMillionMap(state.litellmRawMap);
      state.source = source;
      state.refreshOptions = { ...opts, cachePath };
      state.fetchedAt = source === "upstream" ? new Date().toISOString() : null;
      state.loaded = true;
      state.revision += 1;
      state.negativeCache.clear();
      return state;
    } finally {
      state.loadingPromise = null;
    }
  })();

  return state.loadingPromise;
}

// Misses never block a synchronous calculation. Only initialized server processes
// refresh automatically; a module import (tests, offline tools) does not fetch.
function refreshPricing(opts = {}) {
  if (state.refreshPromise) return state.refreshPromise;
  const now = opts.now ?? Date.now();
  if (state.lastRefreshAttempt && now - state.lastRefreshAttempt < 60_000) return Promise.resolve(false);
  state.lastRefreshAttempt = now;
  const generation = state.generation;
  const options = { ...(state.refreshOptions || {}), ...opts };
  state.refreshPromise = (async () => {
    try {
      const result = await loadLitellmData({ ...options, cachePath: options.cachePath || defaultCachePath(), ttlMs: 0 });
      if (generation !== state.generation) return false;
      if (result.source !== "upstream") { state.refreshFailed = true; return false; }
      const map = buildLitellmPerMillionMap(result.data);
      if (!Object.keys(map).length) { state.refreshFailed = true; return false; }
      state.litellmRawMap = result.data;
      state.litellmPerMillionMap = map;
      state.source = result.source;
      state.fetchedAt = new Date().toISOString();
      state.refreshFailed = false;
      state.revision += 1;
      state.negativeCache.clear();
      return true;
    } catch (_) { if (generation === state.generation) state.refreshFailed = true; return false; }
    finally { if (generation === state.generation) state.refreshPromise = null; }
  })();
  return state.refreshPromise;
}

function getPricingHealth() {
  return { source: state.source, revision: state.revision, fetched_at: state.fetchedAt,
    refreshing: !!state.refreshPromise, status: state.refreshFailed || (state.fetchedAt && Date.now() - Date.parse(state.fetchedAt) > 24 * 60 * 60_000) ? "stale" : state.fetchedAt ? "fresh" : "cached",
    known_models: Object.keys(state.litellmPerMillionMap).length };
}

// For tests: drop loaded state so a fresh call can re-load. Seeds with the
// bundled snapshot so getModelPricing() still works without ensurePricingLoaded.
function resetPricingForTests() {
  state.generation += 1;
  state.loaded = false;
  state.refreshOptions = null;
  state.lastRefreshAttempt = 0;
  state.refreshFailed = false;
  state.fetchedAt = null;
  state.refreshPromise = null;
  state.loadingPromise = null;
  state.litellmRawMap = seedRaw;
  state.litellmPerMillionMap = buildLitellmPerMillionMap(seedRaw);
  state.source = Object.keys(seedRaw).length ? "seed-snapshot:sync" : null;
  state.revision += 1;
  state.negativeCache.clear();
}

function getPricingRevision() {
  return state.revision;
}

function getModelPricing(model, opts = {}) {
  if (!model) return ZERO_PRICING;
  let lookupSource = null;
  if (typeof opts === "string") {
    lookupSource = opts.toLowerCase();
  } else if (typeof opts.source === "string") {
    lookupSource = opts.source.toLowerCase();
  }
  const cacheKey = lookupSource ? `${lookupSource}\0${model}` : model;
  if (state.negativeCache.has(cacheKey)) return ZERO_PRICING;

  const result = lookupPricing(model, {
    curated: curatedOverrides,
    litellm: state.litellmPerMillionMap,
    source: lookupSource,
  });
  if (result.hit) return result.value;

  state.negativeCache.add(cacheKey);
  return ZERO_PRICING;
}

// Callers hit this once per queue row, and a miss walks the whole LiteLLM map,
// so results are memoized per pricing revision. Copies go out so a caller that
// mutates its object cannot poison the cache.
const pricingInfoCache = { revision: -1, entries: new Map() };

// Preserve matcher provenance: a known zero rate is free, a missing model is
// unpriced. Both return zero dollars, but they mean different things in the UI.
function getModelPricingInfo(model, opts = {}) {
  const source = typeof opts === "string" ? opts : opts.source;
  const sourceKey = typeof source === "string" ? source.toLowerCase() : null;
  if (pricingInfoCache.revision !== state.revision) {
    pricingInfoCache.revision = state.revision;
    pricingInfoCache.entries.clear();
  }
  const cacheKey = `${sourceKey || ""}\0${model || ""}`;
  let info = pricingInfoCache.entries.get(cacheKey);
  if (!info) {
    info = computeModelPricingInfo(model, opts, sourceKey);
    pricingInfoCache.entries.set(cacheKey, info);
  }
  return { ...info };
}

function computeModelPricingInfo(model, opts, sourceKey) {
  if (sourceKey === "cursor" && /^grok-bot-(default|automation|cua)$/i.test(String(model).trim())) {
    return { status: "unpriced", source: "cursor_subscription", ...ZERO_PRICING };
  }
  if (LOCAL_INFERENCE_SOURCES.has(sourceKey) || PI_SUBSCRIPTION_SOURCES.has(sourceKey)) {
    return { status: "free", source: LOCAL_INFERENCE_SOURCES.has(sourceKey) ? "local_inference" : "subscription", ...ZERO_PRICING };
  }
  const result = lookupPricing(model, {
    curated: curatedOverrides,
    litellm: state.litellmPerMillionMap,
    source: sourceKey,
  });
  const rates = getModelPricing(model, opts);
  return {
    status: !result.hit ? "unpriced" : [rates.input, rates.output, rates.cache_read, rates.cache_write]
      .some((value) => Number(value) > 0) ? "priced" : "free",
    source: result.hit || result.source === "ambiguous" ? result.source : null,
    input: Number(rates.input) || 0,
    output: Number(rates.output) || 0,
    cache_read: Number(rates.cache_read) || 0,
    cache_write: Number(rates.cache_write) || 0,
  };
}

function isDeepSeekTimePricedModel(model) {
  const lower = String(model || "").toLowerCase();
  return DEEPSEEK_TIME_PRICED_MODELS.some((name) => lower.includes(name));
}

// From 00:00 Beijing time on 2026-08-23 — this instant — DeepSeek bills whole
// Beijing weekends off-peak, peak hours included.
// https://api-docs.deepseek.com/quick_start/pricing/
const DEEPSEEK_WEEKEND_OFF_PEAK_FROM_MS = Date.UTC(2026, 7, 22, 16, 0, 0);

// The weekend is bounded in Beijing time, so it runs 16:00Z Friday to 16:00Z
// Sunday. Shifting the instant by +08:00 before reading the weekday is what puts
// both of those edges in the right place; getUTCDay() on the raw instant marks a
// different 48 hours. China has had no daylight saving since 1991, so the fixed
// offset is exact.
function isBeijingWeekendOffPeak(timestamp) {
  if (timestamp < DEEPSEEK_WEEKEND_OFF_PEAK_FROM_MS) return false;
  const beijingDay = new Date(timestamp + 8 * 60 * 60 * 1000).getUTCDay();
  return beijingDay === 0 || beijingDay === 6;
}

function isDeepSeekOffPeak(row) {
  if (row?.pricing_tier === "off_peak") return true;
  if (row?.pricing_tier === "peak") return false;
  const timestamp = Date.parse(String(row?.hour_start || ""));
  if (!Number.isFinite(timestamp)) return false;
  if (isBeijingWeekendOffPeak(timestamp)) return true;
  const hour = new Date(timestamp).getUTCHours();
  return !((hour >= 1 && hour < 4) || (hour >= 6 && hour < 10));
}

function getRowPricing(row) {
  const pricing = getModelPricing(row?.model, { source: row?.source });
  // AStudio uses iFlytek MaaS fixed prices and does not inherit DeepSeek public API
  // time-based discounts.
  if (String(row?.source || "").toLowerCase() === "acode") return pricing;
  if (!isDeepSeekTimePricedModel(row?.model) || !isDeepSeekOffPeak(row)) return pricing;
  return {
    ...pricing,
    input: (pricing.input || 0) * 0.5,
    output: (pricing.output || 0) * 0.5,
    cache_read: (pricing.cache_read || 0) * 0.5,
    cache_write: (pricing.cache_write || 0) * 0.5,
  };
}

// Same formula and Codex/every-code reasoning-folding rule as the previous
// computeRowCost in src/lib/local-api.js. Moved here so vite mock + local
// server share one source of truth.
function computeRowCost(row) {
  if (LOCAL_INFERENCE_SOURCES.has(String(row?.source || "").toLowerCase())) return 0;
  if (row?.source === "grok") {
    const grokModel = String(row?.model || "").toLowerCase();
    if (grokModel.includes("build-free") || grokModel.includes("free-tier") || grokModel.endsWith("-free")) return 0;
  }
  // Pi can route a turn through a subscription-backed Copilot provider. Pi's
  // usage record reports a zero marginal cost for those turns; do not
  // reinterpret the Claude model name as an Anthropic API bill.
  if (PI_SUBSCRIPTION_SOURCES.has(String(row?.source || "").toLowerCase())) return 0;
  // Some providers (currently Grok) persist an exact server-reported cost on
  // the usage bucket. Prefer it when positive; zero remains the legacy
  // "unreported" sentinel and falls through to model pricing.
  const reportedCost = Number(row?.total_cost_usd);
  if (
    SOURCES_WITH_AUTHORITATIVE_COST.has(row?.source) &&
    Number.isFinite(reportedCost) &&
    reportedCost > 0
  ) return reportedCost;
  const pricing = getRowPricing(row);
  const reasoningIncludedInOutput =
    row.source === "codex" ||
    row.source === "acode" ||
    row.source === "every-code" ||
    row.source === "omo" ||
    row.source === "cline" ||
    row.source === "muse";
  const reasoningCost = reasoningIncludedInOutput
    ? 0
    : (row.reasoning_output_tokens || 0) * (pricing.output || 0);
  const baseCost = (
    ((row.input_tokens || 0) * (pricing.input || 0) +
      (row.output_tokens || 0) * (pricing.output || 0) +
      (row.cached_input_tokens || 0) * (pricing.cache_read || 0) +
      (row.cache_creation_input_tokens || 0) * (pricing.cache_write || 0) +
      reasoningCost) /
    1_000_000
  );

  const model = String(row?.model || "").toLowerCase();
  // Batch/Flex delivery SKUs are not Standard requests; the families added in
  // the v1.5.62 refresh never get the long premium on them (AgentRouter's
  // matcher can price such ids only through a published LiteLLM entry).
  const deliveryTierRow = /(?:^|[-/:_\s.(])(?:batch|flex)(?:$|[-/:_\s.)])/i.test(model);
  const usesOpenAILongContextTier =
    model === "gpt-5.6" || model.includes("gpt-5.6-sol") || model.includes("gpt-6-astra") ||
    model.includes("gpt-6-sol") || model.includes("gpt-6.1-sol") ||
    (!deliveryTierRow && (
      model.includes("gpt-6.1-terra") || /gpt-6[.-]2-(?:astra|sol)/.test(model) ||
      /gpt-6[.-]3-(?:astra-law|astra-healthcare|astra)(?:-?(?:low|medium|high|xhigh|max)(?:-fast)?|-fast)?$/.test(model) ||
      // GPT-6.1 Terra Healthcare long-context tier, including the dashed
      // gpt-6-1-terra-healthcare form. Same confirmed alias set as the matcher.
      /(?:^|[^a-z0-9])gpt-6[.-]1-terra-healthcare(?:(?:-?(?:low|medium|high|xhigh|max)(?:-fast)?)|-fast)?$/.test(model) ||
      // GPT-6 Luna Healthcare long-context tier. Base gpt-6-luna has none.
      /(?:^|[^a-z0-9])gpt-6-luna-healthcare(?:(?:-?(?:low|medium|high|xhigh|max)(?:-fast)?)|-fast)?$/.test(model)));
  const bounded = (value, total) => Math.min(
    Math.max(0, Number(value) || 0), Math.max(0, Number(total) || 0),
  );
  const fields = ["input_tokens", "cached_input_tokens", "cache_creation_input_tokens", "output_tokens", "reasoning_output_tokens"];
  const rates = [pricing.input || 0, pricing.cache_read || 0, pricing.cache_write || 0,
    pricing.output || 0, reasoningIncludedInOutput ? 0 : pricing.output || 0];
  const subsetCost = (prefix, longContext = false, tierPrefix = "") => fields.reduce((sum, field, index) => {
    let tokens = bounded(row[`${prefix}${field}`], row[field]);
    // An intersection cannot exceed either participating subset.
    if (tierPrefix) tokens = Math.min(tokens,
      bounded(row[`long_context_${field}`], row[field]),
      bounded(row[`${tierPrefix}${field}`], row[field]));
    return sum + tokens * rates[index] * (longContext && index >= 3 ? 0.5 : 1);
  }, 0) / 1_000_000;
  const longPremium = usesOpenAILongContextTier ? subsetCost("long_context_", true) : 0;
  let cost = baseCost + longPremium;
  // Speed multiplies the rate for the observed request's context tier. Unknown
  // service tiers stay at the base rate; never infer them from a model name.
  for (const tier of ["priority", "ultrafast"]) {
    const multiplier = Number(pricing[`${tier}_multiplier`]);
    if (!Number.isFinite(multiplier) || multiplier <= 1) continue;
    const prefix = `${tier}_`;
    const tierLongPremium = usesOpenAILongContextTier
      ? subsetCost(`${prefix}long_context_`, true, prefix) : 0;
    cost += (multiplier - 1) * (subsetCost(prefix) + tierLongPremium);
  }
  return cost;
}

// Backwards-compatible MODEL_PRICING export. Test at
// test/model-breakdown.test.js:236 reads `localApi.MODEL_PRICING["kiro-agent"]`
// and expects { input, output, cache_read, cache_write } shape. We expose the
// CURATED.exact map (which contains the kiro entries by design); LiteLLM
// entries are NOT included here because they're keyed dynamically and the old
// table was authoritative for what is now CURATED.
const MODEL_PRICING = curatedOverrides.exact;

module.exports = {
  ensurePricingLoaded,
  refreshPricing,
  getPricingHealth,
  getPricingRevision,
  getModelPricing,
  getModelPricingInfo,
  getRowPricing,
  computeRowCost,
  resetPricingForTests,
  MODEL_PRICING,
  ZERO_PRICING,
  OPENAI_LONG_CONTEXT_INPUT_THRESHOLD,
  // Internal hooks for tests.
  __getStateForTests: () => state,
};
