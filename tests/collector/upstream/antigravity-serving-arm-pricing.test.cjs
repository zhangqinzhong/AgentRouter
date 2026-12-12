// Ported from TokenTracker v1.5.44 (MIT, #1236): Antigravity Gemini Flash
// serving-arm variants, the `minimal` effort level and the gpt-oss-120b free id.
"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const pricing = require("../../../packages/core/src/vendor/tokentracker/lib/pricing");
const matcher = require("../../../packages/core/src/vendor/tokentracker/lib/pricing/matcher");

test("Antigravity Gemini 3.6-3.8 Flash serving arms price at the Flash rate", () => {
  for (const variant of [
    "gemini-3.8-flash-control",
    "gemini-3.7-flash-control",
    "gemini-3.6-flash-control",
    "gemini-3.7-flash-tiered",
    "gemini-3.7-flash-tiered-high",
    "gemini-3.8-flash-minimal",
  ]) {
    const info = pricing.getModelPricingInfo(variant, { source: "antigravity" });
    assert.equal(info.status, "priced", variant);
    assert.equal(info.input, 0.75, variant);
    assert.equal(info.output, 3.75, variant);
    assert.equal(info.cache_read, 0.075, variant);
  }
});

test("Cline gateway namespaces stay free for Flash variants", () => {
  for (const gatewayId of [
    "cline-free/gemini-3.8-flash-n",
    "cline-pass/gemini-3.8-flash-n",
    "cline-free/gemini-3.8-flash-control",
    "cline-pass/google/gemini-3.7-flash-lite",
  ]) {
    const info = pricing.getModelPricingInfo(gatewayId, { source: "cline" });
    assert.equal(info.status, "free", gatewayId);
    assert.equal(info.input, 0, gatewayId);
    assert.equal(info.output, 0, gatewayId);
  }
});

test("minimal effort strips and gpt-oss-120b-free keeps its free suffix", () => {
  assert.equal(matcher.normalizeAntigravityModel("gemini-4-hydrogen-minimal"), "gemini-4-hydrogen");
  assert.equal(matcher.normalizeAntigravityModel("gemini-4-carbon-minimal"), "gemini-4-carbon");
  assert.equal(matcher.normalizeAntigravityModel("gemini-4-neon-minimal"), "gemini-4-neon");
  assert.equal(matcher.normalizeAntigravityModel("gpt-oss-120b-free"), "gpt-oss-120b-free");
  assert.equal(matcher.normalizeAntigravityModel("gemini-gpt-oss-120b-free"), "gpt-oss-120b-free");
});

test("the user's gemini-4-hydrogen-tiered rows are priced", () => {
  const info = pricing.getModelPricingInfo("gemini-4-hydrogen-tiered", { source: "antigravity" });
  assert.equal(info.status, "priced");
  assert.equal(info.input, 1.5);
  assert.equal(info.output, 7.5);
});
