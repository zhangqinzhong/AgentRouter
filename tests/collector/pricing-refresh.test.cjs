"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { createCollector } = require("../../packages/core/src/vendor/tokentracker/collector.cjs");
const pricing = require("../../packages/core/src/vendor/tokentracker/lib/pricing");

const HOUR = 60 * 60 * 1000;

test("a long-running collector refreshes model prices every day and retries failures hourly", async () => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), "ar-pricing-"));
  const seed = require("../../packages/core/src/vendor/tokentracker/lib/pricing/seed-snapshot.json");
  let clock = Date.now();
  let online = true;
  let fetches = 0;
  let rate = 1e-6;
  const fetchImpl = async (url) => {
    if (!String(url).includes("model_prices_and_context_window")) return new Response("{}", { status: 404 });
    fetches += 1;
    if (!online) return new Response("", { status: 503 });
    return Response.json({ ...seed, "ar-test-model": { input_cost_per_token: rate, output_cost_per_token: rate, litellm_provider: "test", mode: "chat" } });
  };
  pricing.resetPricingForTests();
  try {
    const collector = createCollector({ home, fetchImpl, now: () => clock });
    const query = async () => {
      await collector.query("/functions/tokentracker-usage-summary", { from: "2026-12-01", to: "2026-12-02" });
      for (let i = 0; i < 50; i += 1) await new Promise((resolve) => setImmediate(resolve));
      await new Promise((resolve) => setTimeout(resolve, 50));
    };
    await query();
    assert.equal(fetches, 1);
    assert.equal(pricing.getModelPricing("ar-test-model").input, 1);

    clock += 23 * HOUR;
    await query();
    assert.equal(fetches, 1, "prices younger than a day are kept");

    clock += 2 * HOUR;
    online = false;
    await query();
    await query();
    assert.equal(fetches, 2, "a failed refresh is not repeated on every query");
    assert.equal(pricing.getModelPricing("ar-test-model").input, 1, "the loaded prices stay in use");

    clock += HOUR;
    online = true;
    rate = 2e-6;
    await query();
    assert.equal(fetches, 3);
    assert.equal(pricing.getModelPricing("ar-test-model").input, 2);
  } finally {
    pricing.resetPricingForTests();
    await fs.rm(home, { recursive: true, force: true });
  }
});
