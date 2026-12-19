// Ported from TokenTracker v1.5.45–v1.5.62 (MIT): GPT-6.3 Astra and Astra
// Healthcare (ddec10b2, #1267), GPT-6.1 Terra / GPT-6 Luna Healthcare
// (2ac9e80d, #1273), MiniMax-M4-Highspeed (18d4d789, #1286), the bounded
// Antigravity gpt-oss-120b alias (fe25bd12), and the GPT-6.1 Terra / GPT-6.2
// long-context premium already present upstream (2e774e82, ce771c64).
"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const pricing = require("../../../packages/core/src/vendor/tokentracker/lib/pricing");
const matcher = require("../../../packages/core/src/vendor/tokentracker/lib/pricing/matcher");
const curated = require("../../../packages/core/src/vendor/tokentracker/lib/pricing/curated-overrides.json");

const { lookupPricing } = matcher;
const rates = ({ input, output, cache_read, cache_write }) => ({ input, output, cache_read, cache_write });
const close = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 1e-9, `${label ?? ""}: ${actual} != ${expected}`);

// Inject LiteLLM entries the way a live refresh would, then restore the seed.
function withLitellm(extra, fn) {
  const state = pricing.__getStateForTests();
  const saved = state.litellmPerMillionMap;
  state.litellmPerMillionMap = { ...saved, ...extra };
  state.negativeCache.clear();
  try {
    return fn(state.litellmPerMillionMap);
  } finally {
    state.litellmPerMillionMap = saved;
    state.negativeCache.clear();
  }
}

test("MiniMax-M4-Highspeed uses its own rate, not the MiniMax-M4 rate", () => {
  const highspeed = { input: 1.6, output: 6.2, cache_read: 0.1, cache_write: 1.6 };
  for (const name of ["MiniMax-M4-Highspeed", "minimax-m4-highspeed", "minimax/minimax-m4-highspeed", "openrouter/minimax/minimax-m4-highspeed"]) {
    assert.deepEqual(rates(pricing.getModelPricing(name)), highspeed, name);
  }
  assert.deepEqual(rates(pricing.getModelPricing("MiniMax-M4")), { input: 0.8, output: 3.1, cache_read: 0.05, cache_write: 0.8 });
  // A reseller's published exact rate still wins over the contained rule.
  const reseller = { input: 2, output: 7.75, cache_read: 0.125, cache_write: 0 };
  const hit = lookupPricing("empiriolabs/minimax-m4-highspeed", { curated, litellm: { "empiriolabs/minimax-m4-highspeed": reseller } });
  assert.equal(hit.source, "litellm:exact");
  assert.deepEqual(hit.value, reseller);
});

const ASTRA = { input: 8, output: 40, cache_read: 0.4, cache_write: 10 };
const gpt63Variants = (model) => [model, model.replace("6.3", "6-3"), model.toUpperCase(), `openai/${model}`,
  `codex/${model}`, `openrouter/openai/${model}-high`, `${model}high`, `${model}-max`, `${model}-xhigh-fast`];

test("GPT-6.3 Astra and Astra Healthcare are priced offline with the Fast multiplier", () => {
  pricing.resetPricingForTests();
  for (const model of ["gpt-6.3-astra", "gpt-6.3-astra-healthcare"]) {
    for (const source of ["codex", "cursor", "claude", "zed", undefined]) {
      for (const name of gpt63Variants(model)) {
        const actual = pricing.getModelPricing(name, { source });
        assert.deepEqual(rates(actual), ASTRA, `${source}/${name}`);
        assert.equal(actual.priority_multiplier, 2, `${source}/${name}`);
        assert.equal(actual.ultrafast_multiplier, undefined, `${source}/${name}`);
        assert.equal(pricing.getModelPricingInfo(name, { source }).status, "priced", `${source}/${name}`);
      }
    }
  }
  // A stale LiteLLM rate does not replace the curated one, provider-qualified or not.
  const litellm = { "gpt-6.3-astra": { input: 999, output: 999 }, "openai/gpt-6.3-astra": { input: 999, output: 999 } };
  for (const name of ["gpt-6.3-astra", "openai/gpt-6.3-astra"]) {
    const hit = lookupPricing(name, { curated, litellm });
    assert.equal(hit.value.input, 8, name);
    assert.equal(hit.value.priority_multiplier, 2, name);
  }
  for (const prefix of ["cline-free/", "cline-pass/"]) {
    const info = pricing.getModelPricingInfo(`${prefix}gpt-6.3-astra`, { source: "cline" });
    assert.equal(info.status, "free", prefix);
  }
});

test("a LiteLLM rate published for a regional or reseller GPT-6.3 id wins over curated", () => {
  const regional = { input: 8.8, output: 44, cache_read: 0.44, cache_write: 11 };
  const databricks = { input: 8.00002, output: 40.00003, cache_read: 0.39998, cache_write: 9.99999 };
  const litellm = {
    "gpt-6.3-astra": { input: 999, output: 999 }, "openai/gpt-6.3-astra": { input: 999, output: 999 },
    "azure/us/gpt-6.3-astra": regional, "azure/eu/gpt-6.3-astra": regional, "us.openai.gpt-6.3-astra": regional,
    "bedrock_mantle/openai.gpt-6.3-astra": regional, "databricks/system.ai.gpt-6-3-astra": databricks,
  };
  for (const name of ["azure/us/gpt-6.3-astra", "azure/eu/gpt-6.3-astra", "us.openai.gpt-6.3-astra",
    "bedrock_mantle/openai.gpt-6.3-astra"]) {
    for (const source of [undefined, "codex"]) {
      const hit = lookupPricing(name, { curated, litellm, source });
      assert.equal(hit.source, "litellm:exact", `${source}/${name}`);
      assert.deepEqual(hit.value, regional, `${source}/${name}`);
    }
  }
  const dbx = lookupPricing("databricks/system.ai.gpt-6-3-astra", { curated, litellm });
  assert.deepEqual(dbx.value, databricks);
  // Without a published entry for that id, the qualified alias keeps curated.
  const fallback = lookupPricing("azure/apac/gpt-6.3-astra-high", { curated, litellm });
  assert.equal(fallback.source, "curated:gpt-6.3");
  assert.equal(fallback.value.priority_multiplier, 2);
});

test("unpublished GPT-6.3 SKUs stay unpriced even when LiteLLM lists the base id", () => {
  const litellm = { "gpt-6.3-astra": { ...ASTRA } };
  for (const model of ["gpt-6.3", "gpt-6.3-sol", "gpt-6.3-astra-pro", "gpt-6.3-astra-effort", "gpt-6.3-astra-latest",
    "gpt-6.3-astra-2026-12-11", "gpt-6.3-astral", "openai/gpt-6.3-astra-preview", "gpt-6-3-astra-pro",
    "gpt-6.3-astra-healthcare-preview", "gpt-6.3-astra-batch", "batch/gpt-6.3-astra", "gpt-6.3-astra-flex"]) {
    assert.equal(lookupPricing(model, { curated, litellm }).hit, false, model);
    assert.equal(lookupPricing(model, { curated, litellm, source: "codex" }).hit, false, model);
  }
  // An exact LiteLLM entry for the SKU itself still prices it, and, as upstream,
  // so does the bare entry for an id qualified only by its canonical provider.
  const pro = { input: 1, output: 1, cache_read: 0, cache_write: 0 };
  const withPro = { ...litellm, "gpt-6.3-astra-pro": pro };
  const hit = lookupPricing("gpt-6.3-astra-pro", { curated, litellm: withPro });
  assert.equal(hit.source, "litellm:exact");
  assert.deepEqual(hit.value, pro);
  const canonical = lookupPricing("openai/gpt-6.3-astra-pro", { curated, litellm: withPro });
  assert.equal(canonical.source, "litellm:canonical-provider");
  assert.deepEqual(canonical.value, pro);
  // A non-canonical provider prefix does not borrow the bare SKU's entry.
  assert.equal(lookupPricing("azure/us/gpt-6.3-astra-pro", { curated, litellm: withPro }).hit, false);
  // GPT-6.2 behaviour is unchanged.
  assert.equal(pricing.getModelPricing("gpt-6.2-astra").ultrafast_multiplier, 3);
  assert.equal(pricing.getModelPricingInfo("gpt-6.2-astra-effort").status, "unpriced");
});

test("GPT-6.3 long context and Fast compose; Batch/Flex get no long premium", () => {
  const model = "gpt-6.3-astra";
  // 300K input + 100K output, all observed long context: 0.3*16 + 0.1*60.
  const long = { source: "codex", model, input_tokens: 300000, long_context_input_tokens: 300000, output_tokens: 100000, long_context_output_tokens: 100000 };
  for (const name of ["gpt-6.3-astra", "codex/gpt-6.3-astra", "gpt-6-3-astra", "gpt-6.3-astra-xhigh-fast", "openai/gpt-6.3-astra-healthcare-max"]) {
    close(pricing.computeRowCost({ ...long, model: name }), 10.8, name);
  }
  // Batch/Flex ids are priced only through LiteLLM's canonical-provider entry,
  // at Standard, and never get the long-context premium.
  for (const name of ["batch/openai/gpt-6.3-astra", "flex/openai/gpt-6.3-astra"]) {
    close(pricing.computeRowCost({ ...long, model: name }), 0, `${name} without LiteLLM`);
  }
  withLitellm({ "gpt-6.3-astra": { ...ASTRA } }, () => {
    for (const name of ["batch/openai/gpt-6.3-astra", "flex/openai/gpt-6.3-astra"]) {
      close(pricing.computeRowCost({ ...long, model: name }), 0.3 * 8 + 0.1 * 40, name);
    }
    close(pricing.computeRowCost({ ...long, model: "openai/gpt-6.3-astra" }), 10.8, "openai/gpt-6.3-astra");
  });
  close(pricing.computeRowCost({ source: "codex", model, input_tokens: 1e6, priority_input_tokens: 1e6 }), 16, "fast");
  close(pricing.computeRowCost({ ...long, priority_input_tokens: 300000, priority_output_tokens: 100000,
    priority_long_context_input_tokens: 300000, priority_long_context_output_tokens: 100000 }), 21.6, "long + fast");
  // No Ultrafast tier for GPT-6.3 Astra: an observed ultrafast subset stays Standard.
  close(pricing.computeRowCost({ source: "codex", model, input_tokens: 1e6, ultrafast_input_tokens: 1e6 }), 8, "ultrafast");
  close(pricing.computeRowCost({ source: "codex", model, input_tokens: 300000, output_tokens: 100000 }), 0.3 * 8 + 0.1 * 40,
    "a large aggregate alone is not a long request");
});

const TERRA_HC = { input: 1, output: 5, cache_read: 0.05, cache_write: 1.25 };
const LUNA_HC = { input: 0.1, output: 0.5, cache_read: 0.01, cache_write: 0.125 };

test("GPT-6.1 Terra and GPT-6 Luna Healthcare use their official rates and Fast multiplier", () => {
  for (const [model, expected] of [["gpt-6.1-terra-healthcare", TERRA_HC], ["gpt-6-luna-healthcare", LUNA_HC]]) {
    const names = [model, `openai/${model}`, `codex/${model}`, `${model}-high`, `${model}high`, `${model}-xhigh-fast`, `${model}-fast`];
    if (model.includes("6.1")) names.push(model.replace("6.1", "6-1"), `${model.replace("6.1", "6-1")}-max`);
    for (const name of names) {
      for (const source of ["codex", "cursor", undefined]) {
        const actual = pricing.getModelPricing(name, { source });
        assert.deepEqual(rates(actual), expected, `${source}/${name}`);
        assert.equal(actual.priority_multiplier, 2, `${source}/${name}`);
      }
    }
    // Curated beats a provider-qualified LiteLLM entry, so Fast keeps its 2x.
    const hit = lookupPricing(`openai/${model}`, { curated, litellm: { [`openai/${model}`]: { ...expected } } });
    assert.equal(hit.value.priority_multiplier, 2, model);
  }
});

test("unknown Terra/Luna Healthcare suffixes stay unpriced, raw suffixes included", () => {
  const litellm = { "gpt-6.1-terra-healthcare": { ...TERRA_HC }, "gpt-6-luna-healthcare": { ...LUNA_HC } };
  for (const [model, source] of [
    ["gpt-6.1-terra-healthcare-minimal", undefined], ["gpt-6.1-terra-healthcare-minimal", "antigravity"],
    ["gpt-6-luna-healthcare-thinking", "antigravity"], ["gpt-6-luna-healthcare-minimal", "cursor"],
    ["gpt-6-luna-healthcare-pro", undefined], ["gpt-6.1-terra-healthcare-preview", "codex"],
    ["gpt-6-luna-healthcare-latest", undefined], ["gpt-6.1-terra-healthcare-2026-12-11", undefined],
    ["gpt-6.1-terra-healthcarefast", undefined],
    ["gpt-6-luna-healthcare-batch", undefined], ["batch/gpt-6.1-terra-healthcare", undefined],
    ["flex/gpt-6-luna-healthcare", "codex"],
  ]) {
    assert.equal(lookupPricing(model, { curated, litellm, source }).hit, false, `${source}/${model}`);
  }
});

test("Cline free and pass gateway Healthcare ids are free under every normalizer", () => {
  for (const model of ["cline-free/gpt-6-luna-healthcare", "cline-pass/gpt-6.1-terra-healthcare", "cline-free/gpt-6-1-terra-healthcare-high"]) {
    for (const source of ["cline", "claude", "antigravity", undefined]) {
      const hit = lookupPricing(model, { curated, litellm: {}, source });
      assert.equal(hit.source, "curated:cline-gateway", `${source}/${model}`);
      assert.deepEqual(rates(hit.value), { input: 0, output: 0, cache_read: 0, cache_write: 0 }, `${source}/${model}`);
    }
  }
});

test("Terra/Luna Healthcare long-context premium; base Luna has none", () => {
  const long = (model) => pricing.computeRowCost({ source: "codex", model, input_tokens: 300000, long_context_input_tokens: 300000 });
  for (const name of ["gpt-6.1-terra-healthcare", "gpt-6-1-terra-healthcare-high", "openai/gpt-6.1-terra-healthcare-fast"]) {
    close(long(name), 0.3 * 2, name);
  }
  for (const name of ["gpt-6-luna-healthcare", "gpt-6-luna-healthcare-max"]) close(long(name), 0.3 * 0.2, name);
  withLitellm({ "gpt-6-luna": { ...LUNA_HC } }, () => close(long("gpt-6-luna"), 0.3 * 0.1, "gpt-6-luna"));
});

test("GPT-6.1 Terra and GPT-6.2 Astra/Sol requests above 272K get the long-context premium", () => {
  const row = { source: "codex", input_tokens: 300000, output_tokens: 100000, long_context_input_tokens: 300000, long_context_output_tokens: 100000 };
  close(pricing.computeRowCost({ ...row, model: "gpt-6.2-astra" }), 0.3 * 16 + 0.1 * 60, "gpt-6.2-astra");
  close(pricing.computeRowCost({ ...row, model: "gpt-6-2-sol-high" }), 0.3 * 4 + 0.1 * 15, "gpt-6-2-sol-high");
  close(pricing.computeRowCost({ ...row, model: "gpt-6.2-astra-law" }), 0.3 * 16 + 0.1 * 60, "gpt-6.2-astra-law");
  close(pricing.computeRowCost({ ...row, model: "gpt-6.2-sol-healthcare" }), 0.3 * 4 + 0.1 * 15, "gpt-6.2-sol-healthcare");
  withLitellm({ "gpt-6.1-terra": { input: 1, output: 5, cache_read: 0.05, cache_write: 1.25 } }, () => {
    close(pricing.computeRowCost({ ...row, model: "gpt-6.1-terra" }), 0.3 * 2 + 0.1 * 7.5, "gpt-6.1-terra");
    close(pricing.computeRowCost({ ...row, long_context_input_tokens: 0, long_context_output_tokens: 0, model: "gpt-6.1-terra" }),
      0.3 * 1 + 0.1 * 5, "short gpt-6.1-terra");
  });
});

test("Batch/Flex GPT-6.2 ids get no Standard alias and no long-context premium", () => {
  const long = { source: "codex", input_tokens: 300000, long_context_input_tokens: 300000 };
  for (const name of ["batch/gpt-6.2-astra", "flex/gpt-6.2-sol", "gpt-6.2-astra-batch", "gpt-6-2-sol-flex"]) {
    const hit = lookupPricing(name, { curated, litellm: {} });
    assert.equal(hit.hit, false, name);
    assert.equal(hit.source, "unverified-delivery-tier", name);
    close(pricing.computeRowCost({ ...long, model: name }), 0, name);
  }
  // A canonical-provider LiteLLM entry prices the Batch id at Standard, short rate.
  withLitellm({ "gpt-6.2-astra": { input: 8, output: 40, cache_read: 0.4, cache_write: 10 } }, () => {
    close(pricing.computeRowCost({ ...long, model: "batch/openai/gpt-6.2-astra" }), 0.3 * 8, "batch/openai/gpt-6.2-astra");
  });
  withLitellm({ "gpt-6.1-terra": { input: 1, output: 5, cache_read: 0.05, cache_write: 1.25 } }, () => {
    close(pricing.computeRowCost({ ...long, model: "flex/openai/gpt-6.1-terra" }), 0.3 * 1, "flex/openai/gpt-6.1-terra");
  });
  // Standard GPT-6.2 ids are unchanged.
  close(pricing.computeRowCost({ ...long, model: "gpt-6.2-astra" }), 0.3 * 16, "gpt-6.2-astra");
});

test("Antigravity gpt-oss-120b maps only its published serving arms", () => {
  for (const name of ["gpt-oss-120b", "gpt-oss-120b-control", "gpt-oss-120b-tiered", "gpt-oss-120b-tiered-high", "gpt-oss-120b (medium)", "gemini-gpt-oss-120b"]) {
    assert.equal(matcher.normalizeAntigravityModel(name), "antigravity-gpt-oss-120b", name);
    assert.equal(pricing.getModelPricingInfo(name, { source: "antigravity" }).status, "priced", name);
  }
  for (const name of ["gpt-oss-120b-foo", "gpt-oss-120b-control-preview", "gpt-oss-120b-free"]) {
    assert.notEqual(matcher.normalizeAntigravityModel(name), "antigravity-gpt-oss-120b", name);
    assert.equal(lookupPricing(name, { curated, litellm: {}, source: "antigravity" }).hit, false, name);
  }
});
