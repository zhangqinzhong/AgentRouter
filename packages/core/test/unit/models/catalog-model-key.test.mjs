import assert from "node:assert/strict";
import test from "node:test";
import {
  CatalogModelKeyIndex,
  catalogBareModelKey,
  catalogLooseModelKey,
  catalogMakerProviderIds,
  pickCatalogModelCandidate
} from "@agentrouter/core/models/catalog-model-key.ts";

const describe = (item) => ({ owner: item.owner, providerCount: item.providers });

test("bare catalog keys drop relay routing prefixes", () => {
  assert.equal(catalogBareModelKey("baosiai/claude-opus-5-5"), "claude-opus-5-5");
  assert.equal(catalogBareModelKey("WorkClaude/claude/Claude_Opus 5-5"), "claude-opus-5-5");
  assert.equal(catalogBareModelKey(""), "");
});

test("loose catalog keys fold dots and dated snapshots", () => {
  assert.equal(catalogLooseModelKey("claude-opus-5.5"), "claude-opus-5-5");
  assert.equal(catalogLooseModelKey("gpt-6.2-astra-2026-11-20"), "gpt-6-2-astra");
  assert.equal(catalogLooseModelKey("glm-5.4-20261101"), "glm-5-4");
});

test("the record most providers merged into wins a shared bare id", () => {
  const maker = { owner: "openai", providers: 35 };
  const reseller = { owner: "perplexity", providers: 1 };
  assert.equal(pickCatalogModelCandidate([reseller, maker], describe), maker);
});

test("a tie between resellers stays ambiguous unless exactly one is a maker", () => {
  const resellers = [{ owner: "aihubmix", providers: 1 }, { owner: "kilo", providers: 1 }];
  assert.equal(pickCatalogModelCandidate(resellers, describe), undefined);

  const maker = { owner: "ai21", providers: 1 };
  assert.equal(pickCatalogModelCandidate([...resellers, maker], describe), maker);
});

test("maker provider ids cover the ids their prices are published under", () => {
  assert.deepEqual(catalogMakerProviderIds("z-ai").includes("zhipuai"), true);
  assert.deepEqual(catalogMakerProviderIds("unknown-lab"), ["unknown-lab"]);
});

test("the index prefers an exact bare id and falls back to the loose key", () => {
  const index = new CatalogModelKeyIndex(describe);
  const opus = { owner: "anthropic", providers: 40 };
  const glm = { owner: "z-ai", providers: 39 };
  index.add(["anthropic/claude-opus-5-5"], opus);
  index.add(["z-ai/glm-5.4", "zai/glm-5.4"], glm);

  assert.equal(index.find("baosiai/claude-opus-5-5"), opus);
  assert.equal(index.find("claude-opus-5.5"), opus);
  assert.equal(index.find("GLM-5.4"), glm);
  assert.equal(index.find("glm-5-4-20261101"), glm);
  assert.equal(index.find("unknown-model"), undefined);
});
