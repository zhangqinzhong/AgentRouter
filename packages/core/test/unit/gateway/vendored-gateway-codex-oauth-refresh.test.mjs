import assert from "node:assert/strict";
import test from "node:test";
import {
  closeCodexOauthStateStore,
  syncProviderPluginsFromConfig
} from "../../../../../vendor/ai-gateway/src/provider/plugins.ts";

// CliRelay v0.7.0 #1346/#1347/#1353 ports for the retained gateway source:
// single-use Codex refresh tokens are exchanged once, rejected tokens are never
// resent, and an unrecoverable sign-in surfaces as a 401 asking for `codex login`.

const tokenEndpoint = "http://127.0.0.1:49170/oauth/token";
const reloginMessage = "Codex sign-in has expired or was revoked. Run `codex login` again.";

function jwt(payload) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "none", typ: "JWT" })}.${encode(payload)}.signature`;
}

function accessToken(accountId, expiresInSeconds) {
  return jwt({
    "https://api.openai.com/auth": { chatgpt_account_id: accountId },
    exp: Math.floor(Date.now() / 1000) + expiresInSeconds
  });
}

function codexPlugin(codexOauth) {
  const registry = {
    plugins: new Map(),
    register(plugin) {
      this.plugins.set(plugin.key, plugin);
    },
    unregister(key) {
      this.plugins.delete(key);
    }
  };
  const config = {
    plugins: [],
    providerPlugins: [{
      codexOauth: {
        authHeader: "authorization",
        authScheme: "Bearer",
        clientId: "app_test_client",
        enabled: true,
        forceRefresh: false,
        refreshIfMissingAccessToken: true,
        required: true,
        requiredScopes: [],
        scope: "openid profile email offline_access",
        timeoutMs: 2000,
        tokenEndpoint,
        ...codexOauth
      },
      enabled: true,
      key: "ar-local-agent-codex-codex-oauth",
      providerName: "Codex"
    }]
  };
  syncProviderPluginsFromConfig(registry, config);
  const plugin = registry.plugins.get("config:ar-local-agent-codex-codex-oauth");
  assert.ok(plugin?.authenticate);
  return {
    authenticate: (options = {}) => plugin.authenticate({
      config,
      forceCodexOauthRefreshOnce: options.forceCodexOauthRefreshOnce,
      model: "gpt-5-codex",
      passthrough: true,
      request: { headers: {}, log: { info() {}, warn() {} } },
      source: { adapterKey: "openai-responses" },
      sourceAdapterKey: "openai-responses",
      sourceProvider: "openai",
      streaming: false,
      targetProvider: "openai",
      targetProviderConfig: { name: "Codex" },
      upstreamRequest: {
        body: { input: "hi", model: "gpt-5-codex" },
        headers: {},
        method: "POST",
        url: "https://api.openai.com/v1/responses"
      }
    })
  };
}

function mockTokenEndpoint(t, respond) {
  const previousFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init) => {
    assert.equal(String(input), tokenEndpoint);
    const body = JSON.parse(String(init?.body ?? "{}"));
    calls.push(body);
    const { status, payload } = await respond(body, calls.length);
    return new Response(JSON.stringify(payload), {
      headers: { "content-type": "application/json" },
      status
    });
  };
  t.after(() => {
    globalThis.fetch = previousFetch;
  });
  return calls;
}

test("concurrent requests with an expired Codex token share one refresh without scope", async (t) => {
  await closeCodexOauthStateStore();
  const refreshed = accessToken("acct-shared", 3600);
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const calls = mockTokenEndpoint(t, async () => {
    await gate;
    return { payload: { access_token: refreshed, refresh_token: "rt-shared-next" }, status: 200 };
  });
  const { authenticate } = codexPlugin({
    accessToken: accessToken("acct-shared", -600),
    accountId: "acct-shared",
    refreshToken: "rt-shared"
  });

  const pending = [authenticate(), authenticate(), authenticate()];
  await new Promise((resolve) => setTimeout(resolve, 10));
  release();
  const results = await Promise.all(pending);

  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], {
    client_id: "app_test_client",
    grant_type: "refresh_token",
    refresh_token: "rt-shared"
  });
  for (const result of results) {
    assert.equal(result.ok, true);
    assert.equal(result.value.headers.authorization, `Bearer ${refreshed}`);
  }
});

test("a rejected Codex refresh token is never resent and asks for codex login", async (t) => {
  await closeCodexOauthStateStore();
  const calls = mockTokenEndpoint(t, async () => ({
    payload: { error: { code: "refresh_token_reused", message: "Your refresh token has already been used." } },
    status: 400
  }));
  const { authenticate } = codexPlugin({
    accessToken: accessToken("acct-dead", -600),
    accountId: "acct-dead",
    refreshToken: "rt-dead"
  });

  const first = await authenticate();
  assert.deepEqual(first, { error: reloginMessage, ok: false, status: 401 });
  const second = await authenticate();
  assert.deepEqual(second, { error: reloginMessage, ok: false, status: 401 });
  const forced = await authenticate({ forceCodexOauthRefreshOnce: true });
  assert.deepEqual(forced, { error: reloginMessage, ok: false, status: 401 });
  assert.equal(calls.length, 1);
});

test("a token-endpoint 401 keeps a still-valid access token but stops the forced retry refresh", async (t) => {
  await closeCodexOauthStateStore();
  const calls = mockTokenEndpoint(t, async () => ({
    payload: { error: "unauthorized" },
    status: 401
  }));
  const validToken = accessToken("acct-valid", 3600);
  const { authenticate } = codexPlugin({
    accessToken: validToken,
    accountId: "acct-valid",
    forceRefresh: true,
    refreshToken: "rt-valid-but-dead"
  });

  const first = await authenticate();
  assert.equal(first.ok, true);
  assert.equal(first.value.headers.authorization, `Bearer ${validToken}`);
  assert.equal(calls.length, 1);

  const forced = await authenticate({ forceCodexOauthRefreshOnce: true });
  assert.deepEqual(forced, { error: reloginMessage, ok: false, status: 401 });
  assert.equal(calls.length, 1);
});

test("a new sign-in replaces remembered credentials whose refresh token was rejected", async (t) => {
  await closeCodexOauthStateStore();
  const fresh = accessToken("acct-relogin", 3600);
  const calls = mockTokenEndpoint(t, async (body) => {
    if (body.refresh_token === "rt-first") {
      // Rotates the refresh token but hands out an access token that is already stale.
      return { payload: { access_token: accessToken("acct-relogin", -600), refresh_token: "rt-rotated" }, status: 200 };
    }
    if (body.refresh_token === "rt-rotated") {
      return { payload: { error: "invalid_grant" }, status: 400 };
    }
    return { payload: { access_token: fresh, refresh_token: "rt-new-next" }, status: 200 };
  });

  const before = codexPlugin({
    accessToken: accessToken("acct-relogin", -600),
    accountId: "acct-relogin",
    refreshToken: "rt-first"
  });
  assert.equal((await before.authenticate()).ok, true);
  assert.deepEqual(await before.authenticate(), { error: reloginMessage, ok: false, status: 401 });

  const after = codexPlugin({
    accessToken: accessToken("acct-relogin", -600),
    accountId: "acct-relogin",
    refreshToken: "rt-new"
  });
  const result = await after.authenticate();
  assert.equal(result.ok, true);
  assert.equal(result.value.headers.authorization, `Bearer ${fresh}`);
  assert.deepEqual(calls.map((call) => call.refresh_token), ["rt-first", "rt-rotated", "rt-new"]);
});

test("transient Codex refresh failures are retried on the next request", async (t) => {
  await closeCodexOauthStateStore();
  const refreshed = accessToken("acct-transient", 3600);
  const calls = mockTokenEndpoint(t, async (_body, count) => count === 1
    ? { payload: { error: "server_error" }, status: 503 }
    : { payload: { access_token: refreshed, refresh_token: "rt-transient-next" }, status: 200 });
  const { authenticate } = codexPlugin({
    accountId: "acct-transient",
    refreshToken: "rt-transient"
  });

  const first = await authenticate();
  assert.equal(first.ok, false);
  assert.equal(first.status, undefined);
  const second = await authenticate();
  assert.equal(second.ok, true);
  assert.equal(second.value.headers.authorization, `Bearer ${refreshed}`);
  assert.equal(calls.length, 2);
});
