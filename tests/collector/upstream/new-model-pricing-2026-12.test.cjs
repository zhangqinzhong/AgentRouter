// Rates added in TokenTracker v1.5.63-v1.5.67 (MIT, #1318-#1330). The tests are
// AgentRouter's own; the expected prices are the vendors' published ones.
"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const pricing = require("../../../packages/core/src/vendor/tokentracker/lib/pricing");

const rates = (model, source) => {
  const p = pricing.getModelPricing(model, source);
  return [p.input, p.output, p.cache_read];
};

test("Claude 5.6 models use their own rates, not the Opus 5 fallback", () => {
  for (const id of ["claude-opus-5-6", "claude-opus-5.6", "anthropic/claude-opus-5-6", "claude-opus-5-6-20261220"]) {
    assert.deepEqual(rates(id), [4, 20, 0.2], id);
    assert.deepEqual(rates(id, "claude"), [4, 20, 0.2], id);
  }
  assert.deepEqual(rates("claude-opus-5-6-fast"), [8, 40, 0.4]);
  assert.deepEqual(rates("claude-sonnet-5-6"), [2, 10, 0.1]);
  assert.deepEqual(rates("claude-opus-5-5"), [4, 20, 0.2]);
  assert.deepEqual(rates("claude-opus-5-5-fast"), [8, 40, 0.4]);
  assert.deepEqual(rates("claude-fable-5-1"), [10, 50, 0.25]);
  assert.deepEqual(rates("claude-opus-5"), [5, 25, 0.5], "Opus 5 keeps its own rate");
  assert.deepEqual(rates("claude-opus-5-6-latest"), [0, 0, 0], "floating ids stay unpriced");
});

test("new vendor models are priced and close names do not inherit a rate", () => {
  const curated = require("../../../packages/core/src/vendor/tokentracker/lib/pricing/curated-overrides.json").exact;
  for (const id of ["glm-5.4", "glm-5.3-flashx", "kimi-k3.2-flash", "step-5", "step-5-preview", "mimo-v2.6-pro", "mimo-v2.6-flash", "gemini-helium", "gpt-6.3-astra-law", "gpt-6.2-cyber"]) {
    assert.ok(curated[id].input > 0, id);
    assert.deepEqual(rates(id).slice(0, 2), [curated[id].input, curated[id].output], id);
  }
  assert.deepEqual(rates("kimi-k3.2-flash").slice(0, 2), [0.3, 1.2]);
  for (const id of ["footstep-5", "mimo-v2.6-unknown", "gemini-helium-lite", "kimi-k3.2-flash-latest"]) {
    assert.deepEqual(rates(id), [0, 0, 0], id);
  }
});

test("earlier models keep their rates after the matcher merge", () => {
  assert.deepEqual(rates("gpt-6.3-astra").every((value) => value > 0), true);
  assert.deepEqual(rates("gemini-3.8-flash-control"), rates("gemini-3.8-flash"));
  assert.notDeepEqual(rates("glm-5.3"), [0, 0, 0]);
  assert.notDeepEqual(rates("deepseek-v4-pro"), [0, 0, 0]);
});

test("GPT-6.3 Astra Law pays the long-context premium like Astra", () => {
  const cost = (model, long) => pricing.computeRowCost({ source: "codex", model, input_tokens: 400000, output_tokens: 1000, total_tokens: 401000,
    long_context_input_tokens: long ? 400000 : 0, long_context_output_tokens: long ? 1000 : 0 });
  for (const model of ["gpt-6.3-astra", "gpt-6.3-astra-law"]) assert.ok(cost(model, true) > cost(model, false), model);
});
