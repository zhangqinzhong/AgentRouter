// Adapted from TokenTracker 3196fb4b/eb45a2c2 (#1246, v1.5.45/46) and the
// identity-under-timeout part of 372168df: Grok Build 2.0 stores a Cursor
// session under cursor::session in ~/.grok/auth.json. It must never be treated
// as an OIDC login, refreshed, or written back.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const LIB = path.join(__dirname, "..", "..", "..", "packages", "core", "src", "vendor", "tokentracker", "lib");
const grok = require(path.join(LIB, "grok-limits.js"));
const { withAccountLimitsCache } = require(path.join(LIB, "account-limits-cache.js"));
const { getUsageLimits, resetUsageLimitsCache, cursorSandDuplicatesGrokPool } = require(path.join(LIB, "usage-limits.js"));

const EXCHANGE = "https://api2.cursor.sh/auth/grok-build-xai-token";
const DASHBOARD = "https://api2.cursor.sh/aiserver.v1.DashboardService";
const CREDITS = "https://cli-chat-proxy.grok.com/v1/billing?format=credits";

const jwt = (payload) => {
  const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${b64({ alg: "none" })}.${b64(payload)}.sig`;
};
const json = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, async json() { return body; } });
const html = () => ({ ok: true, status: 200, async json() { throw new SyntaxError("Unexpected token <"); } });

function grokHome(t, auth) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "ar-grok-v2-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = path.join(home, ".grok");
  fs.mkdirSync(dir, { recursive: true });
  const authPath = path.join(dir, "auth.json");
  const raw = JSON.stringify(auth);
  fs.writeFileSync(authPath, raw);
  return { home, env: { GROK_HOME: dir }, authPath, raw };
}

const weeklyCredits = (percent, products = []) => ({
  config: {
    currentPeriod: { type: "USAGE_PERIOD_TYPE_WEEKLY", start: "2026-12-02T16:32:09.185Z", end: "2099-12-09T16:32:09.185Z" },
    creditUsagePercent: percent,
    productUsage: products,
  },
});

const cursorUsage = {
  currentUsage: {
    billingCycleStart: "1796229129185",
    billingCycleEnd: "4100000000000",
    planUsage: { totalPercentUsed: 54.78 },
    spendLimitUsage: { limitType: "user" },
    enabled: true,
  },
  planInfo: {
    planInfo: {
      planName: "Premium",
      billingCycleEnd: "4100000000000",
      includedUsagePeriod: "INCLUDED_USAGE_PERIOD_WEEKLY",
      includedUsageResetsAt: "4100000000000",
    },
  },
  hardLimit: { hardLimit: 2147483647 },
};

const CURSOR_SUB = "auth0|user_01CURSOR";
const XAI_SUB = "xai-account-1";
const cursorSession = (overrides = {}) => ({
  key: jwt({ sub: CURSOR_SUB }),
  refresh_token: "cursor-refresh",
  oidc_issuer: "https://cursor.com",
  expires_at: "2099-01-01T00:00:00Z",
  ...overrides,
});
const xaiLogin = () => ({ key: jwt({ sub: XAI_SUB }), refresh_token: "xai-refresh", expires_at: "2099-01-01T00:00:00Z" });

test("cursor:: scopes and Cursor issuers are never OIDC logins", () => {
  assert.equal(grok.resolveGrokOidcClientId({ oidc_issuer: "https://cursor.com", refresh_token: "rt" }, "cursor::session"), null);
  assert.equal(grok.resolveGrokOidcClientId({}, "cursor::api_key"), null);
  assert.equal(grok.resolveGrokOidcClientId({ oidc_issuer: "https://authentication.cursor.sh" }, "a::b"), null);
  assert.equal(grok.resolveGrokOidcClientId({}, "https://auth.x.ai::client-1"), "client-1");
  assert.equal(grok.classifyGrokAuthScope("cursor::session", {}), "cursor_session");
  assert.equal(grok.classifyGrokAuthScope("cursor::xai_api_key", {}), "ignored");
  assert.equal(grok.classifyGrokAuthScope("https://auth.x.ai::client-1", {}), "xai_oidc");
});

test("cursor::session is exchanged in memory for the product breakdown and auth.json is untouched", async (t) => {
  const { home, env, authPath, raw } = grokHome(t, { "cursor::session": cursorSession() });
  const minted = jwt({ sub: "minted-xai-sub" });
  const seen = [];
  const result = await grok.fetchGrokLimits({
    home, env, timeoutMs: 5_000,
    fetchImpl: async (url, options) => {
      seen.push(String(url));
      assert.equal(options.redirect, "error");
      if (String(url) === EXCHANGE) {
        assert.equal(options.method, "GET");
        assert.equal(options.headers.Authorization, `Bearer ${cursorSession().key}`);
        assert.equal(options.headers["x-cursor-client-type"], "cli");
        return json({ outcome: "token", accessToken: minted, expiresInSeconds: 21600 });
      }
      if (String(url) === CREDITS) {
        assert.equal(options.headers.Authorization, `Bearer ${minted}`);
        return json(weeklyCredits(54.78, [{ product: "GrokBot", usagePercent: 21.5 }, { product: "GrokBuild", usagePercent: 5 }]));
      }
      throw new Error(`unexpected request ${url}`);
    },
  });
  assert.deepEqual(seen, [EXCHANGE, CREDITS]);
  assert.equal(result.error, null);
  assert.equal(result.primary_window.used_percent, 54.78);
  assert.deepEqual(result.products.map((p) => p.product), ["GrokBot", "GrokBuild"]);
  // The cache follows the Cursor login, not the minted token.
  assert.equal(result.cache_identity, CURSOR_SUB);
  assert.equal(fs.readFileSync(authPath, "utf8"), raw);
});

test("a non-token exchange falls back to Cursor DashboardService without any OIDC refresh", async (t) => {
  const { home, env, authPath, raw } = grokHome(t, {
    "cursor::session": cursorSession(),
    "https://auth.x.ai::client-1": xaiLogin(),
  });
  const seen = [];
  const result = await grok.fetchGrokLimits({
    home, env, timeoutMs: 5_000,
    fetchImpl: async (url, options) => {
      seen.push(String(url));
      assert.equal(options.redirect, "error");
      if (String(url) === EXCHANGE) return json({ outcome: "not_eligible" });
      if (String(url) === `${DASHBOARD}/GetCurrentPeriodUsage`) return json(cursorUsage.currentUsage);
      if (String(url) === `${DASHBOARD}/GetPlanInfo`) return json(cursorUsage.planInfo);
      if (String(url) === `${DASHBOARD}/GetHardLimit`) return json(cursorUsage.hardLimit);
      throw new Error(`unexpected request ${url}`);
    },
  });
  assert.equal(seen.some((url) => url.includes("oauth2/token")), false);
  assert.equal(seen.some((url) => url.startsWith("https://cli-chat-proxy.grok.com")), false);
  assert.equal(result.error, null);
  assert.equal(result.period_type, "weekly");
  assert.equal(result.primary_window.used_percent, 54.78);
  assert.deepEqual(result.products, []);
  assert.equal(result.cache_identity, CURSOR_SUB);
  assert.equal(fs.readFileSync(authPath, "utf8"), raw);
});

test("a rejected Cursor session uses the Grok 1.x login when present, else asks to log in", async (t) => {
  const rejected = async (url) => {
    if (String(url) === EXCHANGE) return json({}, 401);
    throw new Error(`unexpected request ${url}`);
  };
  const solo = grokHome(t, { "cursor::session": cursorSession() });
  const identities = [];
  const failed = await grok.fetchGrokLimits({ ...solo, timeoutMs: 5_000, fetchImpl: rejected, onIdentity: (id) => identities.push(id) });
  assert.equal(failed.auth_error, true);
  assert.match(failed.error, /grok login/);
  assert.deepEqual(identities, [CURSOR_SUB]);
  assert.equal(fs.readFileSync(solo.authPath, "utf8"), solo.raw);

  const both = grokHome(t, { "cursor::session": cursorSession(), "https://auth.x.ai::client-1": xaiLogin() });
  const reported = [];
  const legacy = await grok.fetchGrokLimits({
    ...both, timeoutMs: 5_000, onIdentity: (id) => reported.push(id),
    fetchImpl: async (url, options) => {
      if (String(url) === EXCHANGE) return json({}, 401);
      if (String(url) === CREDITS) {
        assert.equal(options.headers.Authorization, `Bearer ${xaiLogin().key}`);
        return json(weeklyCredits(12));
      }
      throw new Error(`unexpected request ${url}`);
    },
  });
  assert.equal(legacy.error, null);
  assert.equal(legacy.primary_window.used_percent, 12);
  assert.equal(legacy.cache_identity, XAI_SUB);
  assert.equal(reported.at(-1), XAI_SUB);
});

test("an expired Cursor session defers to Grok 1.x; cursor::api_key entries are ignored", async (t) => {
  const both = grokHome(t, {
    "cursor::session": cursorSession({ expires_at: "2000-01-01T00:00:00Z" }),
    "https://auth.x.ai::client-1": xaiLogin(),
  });
  assert.equal(grok.loadGrokAuthEntry(both).scopeKey, "https://auth.x.ai::client-1");
  assert.equal(grok.resolveGrokCacheIdentity(both), XAI_SUB);
  const seen = [];
  const result = await grok.fetchGrokLimits({
    ...both, timeoutMs: 5_000,
    fetchImpl: async (url) => { seen.push(String(url)); return json(weeklyCredits(30)); },
  });
  assert.deepEqual(seen, [CREDITS]);
  assert.equal(result.cache_identity, XAI_SUB);

  const keysOnly = grokHome(t, { "cursor::api_key": { key: "k1" }, "cursor::xai_api_key": { key: "k2" } });
  const none = await grok.fetchGrokLimits({ ...keysOnly, fetchImpl: async () => { throw new Error("no request expected"); } });
  assert.deepEqual(none, { configured: false });

  const fresh = grokHome(t, { "cursor::session": cursorSession(), "https://auth.x.ai::client-1": xaiLogin() });
  assert.equal(grok.resolveGrokCacheIdentity(fresh), CURSOR_SUB);
});

test("a Cursor session without a key asks to log in instead of refreshing", async (t) => {
  const { home, env, authPath, raw } = grokHome(t, { "cursor::session": { refresh_token: "cursor-refresh", oidc_issuer: "https://cursor.com" } });
  const result = await grok.fetchGrokLimits({ home, env, fetchImpl: async () => { throw new Error("no request expected"); } });
  assert.equal(result.auth_error, true);
  assert.match(result.error, /grok login/);
  assert.equal(fs.readFileSync(authPath, "utf8"), raw);
});

test("an HTML 200 from the token endpoint is an invalid refresh response", async () => {
  await assert.rejects(
    grok.refreshGrokTokens({ refreshToken: "rt", clientId: "client-1", fetchImpl: async (_url, options) => {
      assert.equal(options.redirect, "error");
      return html();
    } }),
    (error) => error.code === "REFRESH_INVALID_RESPONSE",
  );
});

test("DashboardService errors are bounded and auth codes ask to log in", async () => {
  await assert.rejects(
    grok.fetchGrokCursorBilling("token", { timeoutMs: 2_000, fetchImpl: async (url) => (String(url).endsWith("GetCurrentPeriodUsage")
      ? json({ code: "internal", message: `bad\n\nthing ${"x".repeat(400)}` })
      : json({})) }),
    (error) => !error.message.includes("\n") && error.message.length < 200,
  );
  await assert.rejects(
    grok.fetchGrokCursorBilling("token", { timeoutMs: 2_000, fetchImpl: async () => json({ code: "unauthenticated", message: "no" }) }),
    (error) => error.code === "GROK_REAUTH_REQUIRED",
  );
});

test("Grok Build 2.0 normalization reads weekly resets and fixed on-demand caps", () => {
  const weekly = grok.normalizeGrokCursorUsageResponse({
    currentUsage: { billingCycleStart: "1796229129185", billingCycleEnd: "1796833929185", planUsage: { limit: 2000 }, spendLimitUsage: { limitType: "user", individualUsed: 1250 }, enabled: true },
    planInfo: { planInfo: { billingCycleEnd: "1797579157772", includedUsagePeriod: "INCLUDED_USAGE_PERIOD_WEEKLY", includedUsageResetsAt: "1796833929185" } },
    hardLimit: { hardLimit: 50, noUsageBasedAllowed: false },
  });
  assert.equal(weekly.period_type, "weekly");
  assert.deepEqual(weekly.primary_window, { used_percent: 0, reset_at: "2026-12-09T16:32:09.185Z" });
  assert.equal(weekly.on_demand_cap, 5000);
  assert.deepEqual(weekly.secondary_window, { used_percent: 25, reset_at: "2026-12-18T07:32:37.772Z" });
  const team = grok.normalizeGrokCursorUsageResponse({
    currentUsage: { billingCycleStart: "1796229129185", billingCycleEnd: "1796833929185", planUsage: { totalPercentUsed: 15 }, spendLimitUsage: { limitType: "team", individualUsed: 100 }, enabled: true },
    hardLimit: { hardLimit: 50 },
  });
  assert.equal(team.secondary_window, null);
  assert.throws(() => grok.normalizeGrokCursorUsageResponse({
    currentUsage: { billingCycleStart: "1796229129185", billingCycleEnd: "1796833929185", planUsage: { totalPercentUsed: "55%" }, enabled: true },
  }), /no quota windows/);
});

test("the quota cache follows the account a fetcher reports and fails closed on null", async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "ar-grok-cache-id-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const window = (n) => ({ configured: true, primary_window: { used_percent: n, reset_at: "2099-01-01T00:00:00Z" } });
  const run = (slot, identity = () => CURSOR_SUB) => withAccountLimitsCache({ home, provider: "grok", identity, fetchLimits: async () => slot });
  // The Cursor login was rejected and the xAI login served the quota.
  const served = await run({ ...window(40), cache_identity: XAI_SUB });
  assert.equal("cache_identity" in served, false);
  // A later timeout attributed to the xAI login reads that entry, not the
  // Cursor one.
  assert.equal((await run({ configured: true, error: "timeout", cache_identity: XAI_SUB })).primary_window.used_percent, 40);
  assert.equal((await run({ configured: true, error: "timeout", cache_identity: CURSOR_SUB })).error, "timeout");
  assert.equal((await run({ configured: true, error: "timeout", cache_identity: null })).error, "timeout");
  await run({ ...window(70), cache_identity: null });
  assert.equal((await run({ configured: true, error: "timeout", cache_identity: XAI_SUB })).primary_window.used_percent, 40);
});

test("Grok Build signed in as the same Cursor account hides the duplicate Sand bar", () => {
  const cursor = { configured: true, quaternary_window: { used_percent: 40, reset_at: "2099-01-01T00:00:00Z" } };
  const pool = { configured: true, primary_window: { used_percent: 40.5, reset_at: "2099-01-01T00:00:01Z" }, products: [] };
  assert.equal(cursorSandDuplicatesGrokPool(cursor, pool), false);
  assert.equal(cursorSandDuplicatesGrokPool(cursor, pool, { sameAccount: true }), true);
});

test("the Grok Build card reads a cursor::session login end to end", async (t) => {
  const { home, env, authPath, raw } = grokHome(t, { "cursor::session": cursorSession() });
  const options = (fetchImpl) => ({
    home, env, platform: "linux", provider: "grok", forceRefresh: true, providerTimeoutMs: 2_000,
    commandRunner: () => { throw new Error("Unrelated CLI queried"); },
    securityRunner: () => { throw new Error("Unrelated keychain queried"); },
    fetchImpl,
  });
  resetUsageLimitsCache();
  t.after(() => resetUsageLimitsCache());
  const minted = jwt({ sub: "minted" });
  const first = await getUsageLimits(options(async (url, init) => {
    if (String(url) === EXCHANGE) return json({ outcome: "token", accessToken: minted });
    // The Cursor session itself is not an xAI bearer.
    if (String(url) === CREDITS) return init.headers.Authorization === `Bearer ${minted}` ? json(weeklyCredits(33)) : json({}, 401);
    throw new Error(`unexpected request ${url}`);
  }));
  assert.equal(first.grok.error, null);
  assert.equal(first.grok.primary_window.used_percent, 33);
  assert.equal("cache_identity" in first.grok, false);
  // A hung poll is attributed to the in-flight Cursor login and serves its
  // last good quota.
  const hung = await getUsageLimits(options(() => new Promise(() => {})));
  assert.equal(hung.grok.stale, true);
  assert.equal(hung.grok.primary_window.used_percent, 33);
  assert.equal(fs.readFileSync(authPath, "utf8"), raw);
  assert.equal(fs.existsSync(path.join(home, ".agentrouter", "collector", "tracker", "agentrouter-grok-limits-cache.json")), true);
});
