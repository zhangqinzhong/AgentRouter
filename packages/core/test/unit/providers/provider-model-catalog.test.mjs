import assert from "node:assert/strict";
import test from "node:test";
import { getProviderCatalogModels } from "@agentrouter/core/providers/model-catalog.ts";

test("provider model catalog exposes models.json settings as editable defaults", () => {
  const catalog = getProviderCatalogModels({
    baseUrl: "https://api.anthropic.com",
    providerPresetId: "anthropic"
  });
  const metadata = catalog.modelMetadata?.["claude-sonnet-4-6"];

  assert.ok(catalog.models.includes("claude-sonnet-4-6"));
  assert.equal(metadata?.contextWindow, 1_000_000);
  assert.equal(metadata?.maxOutputTokens, 128_000);
  assert.equal(metadata?.capabilities?.imageInput, true);
  assert.equal(metadata?.pricing?.inputUsdPerMillionTokens, 3);
  assert.equal(metadata?.pricing?.outputUsdPerMillionTokens, 15);
  assert.equal(metadata?.pricing?.cacheReadUsdPerMillionTokens, 0.3);
  assert.equal(metadata?.pricing?.cacheWrite5mUsdPerMillionTokens, 3.75);
  assert.equal(metadata?.pricing?.cacheWrite1hUsdPerMillionTokens, 6);
});

test("provider model catalog maps preset aliases to models.json defaults", () => {
  const catalog = getProviderCatalogModels({ providerPresetId: "kimi-coding" });
  const metadata = catalog.modelMetadata?.["kimi-for-coding"];

  assert.deepEqual(catalog.models, ["kimi-for-coding"]);
  assert.equal(metadata?.contextWindow, 1_048_576);
  assert.equal(metadata?.capabilities?.imageInput, true);
});

test("relays outside the catalog get model presets from the model id", () => {
  const catalog = getProviderCatalogModels({
    baseUrl: "https://relay.invalid/v1",
    models: ["baosiai/claude-opus-5-5", "glm-5.4", "gpt-6.2-astra", "relay-internal-model"],
    name: "Relay"
  });

  // "Relay" only resembles a catalog reseller's name, so the makers' records win.
  const opus = catalog.modelMetadata?.["baosiai/claude-opus-5-5"];
  assert.ok(opus?.contextWindow && opus.contextWindow >= 200_000);
  assert.ok(opus?.pricing?.inputUsdPerMillionTokens !== undefined);
  assert.ok(opus?.pricing?.outputUsdPerMillionTokens !== undefined);
  assert.ok((opus?.supportedReasoningLevels?.length ?? 0) > 0);
  assert.deepEqual(catalog.modelMetadataSources?.["baosiai/claude-opus-5-5"], {
    catalogModel: "anthropic/claude-opus-5-5",
    matchedBy: "model",
    provider: "anthropic",
    providerName: "Anthropic"
  });
  assert.equal(catalog.modelMetadataSources?.["glm-5.4"]?.catalogModel, "z-ai/glm-5.4");
  assert.ok(catalog.modelMetadata?.["glm-5.4"]?.pricing?.inputUsdPerMillionTokens !== undefined);
  assert.equal(catalog.modelMetadataSources?.["gpt-6.2-astra"]?.catalogModel, "openai/gpt-6.2-astra");
  assert.equal(catalog.modelMetadata?.["relay-internal-model"], undefined);
  assert.equal(catalog.modelMetadataSources?.["relay-internal-model"], undefined);
});

test("model id presets never replace the matched provider's own records", () => {
  const catalog = getProviderCatalogModels({
    baseUrl: "https://api.anthropic.com",
    models: ["claude-sonnet-4-6"],
    providerPresetId: "anthropic"
  });

  assert.equal(catalog.modelMetadata?.["claude-sonnet-4-6"]?.pricing?.inputUsdPerMillionTokens, 3);
  assert.equal(catalog.modelMetadataSources?.["claude-sonnet-4-6"]?.matchedBy, "provider");
});

test("provider model catalog exposes reasoning, web search, and image presets", () => {
  const catalog = getProviderCatalogModels({ providerPresetId: "openai" });
  const metadata = catalog.modelMetadata?.["gpt-5"];

  assert.deepEqual(metadata?.supportedReasoningLevels?.map((level) => level.effort), [
    "low",
    "medium",
    "high"
  ]);
  assert.equal(metadata?.capabilities?.webSearch, true);
  assert.equal(metadata?.capabilities?.imageInput, true);
});
