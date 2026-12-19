import assert from "node:assert/strict";
import test from "node:test";
import {
  codexOauthReloginMessage,
  isCodexRefreshTokenRejected,
  isPermanentCodexRefreshFailure,
  refreshCodexOauthToken,
  resetCodexOauthRefreshStateForTest
} from "@agentrouter/core/providers/codex-oauth-refresh.ts";

// CliRelay v0.7.0 #1346/#1347/#1353: single-use refresh tokens are exchanged
// once, rejected ones are never resent, and the body omits `scope`.

const tokenEndpoint = "http://127.0.0.1:49180/oauth/token";
const clientId = "app_test_client";

function jwt(payload) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "none", typ: "JWT" })}.${encode(payload)}.signature`;
}

function mockTokenEndpoint(t, respond) {
  const previousFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init) => {
    assert.equal(String(input), tokenEndpoint);
    const body = JSON.parse(String(init?.body ?? "{}"));
    calls.push(body);
    const { status, payload } = await respond(body, calls.length);
    return new Response(JSON.stringify(payload), { headers: { "content-type": "application/json" }, status });
  };
  t.after(() => {
    globalThis.fetch = previousFetch;
    resetCodexOauthRefreshStateForTest();
  });
  return calls;
}

function refresh(refreshToken) {
  return refreshCodexOauthToken({ clientId, refreshToken, timeoutMs: 2000, tokenEndpoint });
}

test("permanent Codex refresh failures match codex-rs and CliRelay", () => {
  assert.equal(isPermanentCodexRefreshFailure(401, ""), true);
  assert.equal(isPermanentCodexRefreshFailure(400, JSON.stringify({ error: "invalid_grant" })), true);
  assert.equal(isPermanentCodexRefreshFailure(400, JSON.stringify({ error: { code: "refresh_token_reused" } })), true);
  assert.equal(isPermanentCodexRefreshFailure(403, "Token has been revoked"), true);
  assert.equal(isPermanentCodexRefreshFailure(503, JSON.stringify({ error: "server_error" })), false);
  assert.equal(isPermanentCodexRefreshFailure(403, "<html>Just a moment...</html>"), false);
});

test("concurrent Codex refreshes of one token share a single request without scope", async (t) => {
  const accessToken = jwt({ exp: Math.floor(Date.now() / 1000) + 3600 });
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const calls = mockTokenEndpoint(t, async () => {
    await gate;
    return { payload: { access_token: accessToken, refresh_token: "rt-next" }, status: 200 };
  });

  const pending = [refresh("rt-shared"), refresh("rt-shared"), refresh("rt-shared")];
  release();
  const results = await Promise.all(pending);
  const later = await refresh("rt-shared");

  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { client_id: clientId, grant_type: "refresh_token", refresh_token: "rt-shared" });
  for (const result of [...results, later]) {
    assert.equal(result.accessToken, accessToken);
    assert.equal(result.refreshToken, "rt-next");
  }
});

test("a rejected Codex refresh token is remembered and never sent again", async (t) => {
  const calls = mockTokenEndpoint(t, async () => ({
    payload: { error: { code: "refresh_token_reused", message: "Already used." } },
    status: 400
  }));

  await assert.rejects(refresh("rt-dead"), { message: codexOauthReloginMessage });
  await assert.rejects(refresh("rt-dead"), { message: codexOauthReloginMessage });
  assert.equal(calls.length, 1);
  assert.equal(isCodexRefreshTokenRejected({ clientId, refreshToken: "rt-dead", tokenEndpoint }), true);
  assert.equal(isCodexRefreshTokenRejected({ clientId, refreshToken: "rt-other", tokenEndpoint }), false);
});

test("a spent Codex refresh token continues from the token it was rotated to", async (t) => {
  const expired = jwt({ exp: Math.floor(Date.now() / 1000) - 600 });
  const fresh = jwt({ exp: Math.floor(Date.now() / 1000) + 3600 });
  const calls = mockTokenEndpoint(t, async (body) => body.refresh_token === "rt-one"
    ? { payload: { access_token: expired, refresh_token: "rt-two" }, status: 200 }
    : { payload: { access_token: fresh, refresh_token: "rt-three" }, status: 200 });

  assert.equal((await refresh("rt-one")).accessToken, expired);
  const second = await refresh("rt-one");

  assert.equal(second.accessToken, fresh);
  assert.deepEqual(calls.map((call) => call.refresh_token), ["rt-one", "rt-two"]);
});

test("transient Codex refresh failures are not remembered", async (t) => {
  const accessToken = jwt({ exp: Math.floor(Date.now() / 1000) + 3600 });
  const calls = mockTokenEndpoint(t, async (_body, count) => count === 1
    ? { payload: { error: "server_error" }, status: 503 }
    : { payload: { access_token: accessToken }, status: 200 });

  await assert.rejects(refresh("rt-transient"), /HTTP 503: server_error/);
  const result = await refresh("rt-transient");

  assert.equal(result.accessToken, accessToken);
  assert.equal(result.refreshToken, "rt-transient");
  assert.equal(calls.length, 2);
});
