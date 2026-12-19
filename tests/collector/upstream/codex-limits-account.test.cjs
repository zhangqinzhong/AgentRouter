// Adapted from TokenTracker 372168df (test/codex-limits-account.test.js):
// Codex quota caches are bound to the logged-in ChatGPT account.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const { getUsageLimits, resetUsageLimitsCache } = require("../../../packages/core/src/vendor/tokentracker/lib/usage-limits");

const WHAM_URL = "https://chatgpt.com/backend-api/wham/usage";
const inactiveRunner = () => ({ status: 1, stdout: "" });

function setup(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "ar-codex-account-"));
  t.after(() => {
    resetUsageLimitsCache();
    fs.rmSync(home, { recursive: true, force: true });
  });
  resetUsageLimitsCache();
  const codexHome = path.join(home, ".codex");
  fs.mkdirSync(codexHome);
  const cachePath = path.join(home, ".agentrouter/collector/tracker/codex-usage-limits-cache.json");
  async function poll(account, { offline = false } = {}) {
    fs.writeFileSync(path.join(codexHome, "auth.json"), JSON.stringify({
      tokens: { access_token: "fixture-token", account_id: account },
    }));
    const result = await getUsageLimits({
      home,
      env: { CODEX_HOME: codexHome },
      platform: "linux",
      provider: "codex",
      providerTimeoutMs: 1000,
      securityRunner: inactiveRunner,
      commandRunner: inactiveRunner,
      async fetchImpl(url) {
        if (offline || url !== WHAM_URL) return { ok: false, status: 500, json: async () => ({}) };
        const primary_window = {
          used_percent: account === "account-a" ? 90 : 4,
          limit_window_seconds: 18000,
          reset_at: Math.floor(Date.now() / 1000) + 7200,
        };
        return { ok: true, status: 200, json: async () => ({ rate_limit: { primary_window } }) };
      },
    });
    return result.codex;
  }
  return { home, cachePath, poll };
}

test("switching Codex accounts does not reuse the previous account's memory or disk limits", async (t) => {
  const { cachePath, poll } = setup(t);
  const a = await poll("account-a");
  assert.equal(a.primary_window.used_percent, 90);
  // No reset between polls: the two-minute aggregate must not serve account A.
  const b = await poll("account-b");
  assert.equal(b.primary_window.used_percent, 4);
  assert.match(a.account_key, /^[0-9a-f]{24}$/);
  assert.notEqual(a.account_key, b.account_key);
  assert.doesNotMatch(JSON.stringify(b), /account-b|fixture-token/);
  const disk = fs.readFileSync(cachePath, "utf8");
  assert.equal(JSON.parse(disk).codex.account_key, b.account_key);
  assert.doesNotMatch(disk, /account-a|account-b|fixture-token/);

  resetUsageLimitsCache();
  const stale = await poll("account-b", { offline: true });
  assert.equal(stale.stale, true);
  assert.equal(stale.account_key, b.account_key);
  assert.equal(stale.primary_window.used_percent, 4);

  resetUsageLimitsCache();
  const failed = await poll("account-a", { offline: true });
  assert.equal(failed.primary_window, undefined);
  assert.equal(failed.account_key, a.account_key);
  assert.match(failed.error, /500/);
});

test("a Codex cache written before account binding is never served", async (t) => {
  const { cachePath, poll } = setup(t);
  fs.mkdirSync(path.dirname(cachePath), { recursive: true });
  fs.writeFileSync(cachePath, JSON.stringify({
    codex: {
      primary_window: { used_percent: 77, limit_window_seconds: 18000, reset_at: Math.floor(Date.now() / 1000) + 3600 },
      cached_at: new Date().toISOString(),
    },
  }));
  const result = await poll("account-a", { offline: true });
  assert.equal(result.primary_window, undefined);
  assert.match(result.error, /500/);
});
