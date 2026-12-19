import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
import {codexOauthReloginMessage, patchGatewayCodexOauthRefresh} from '../../build/patches/gateway-codex-oauth-refresh.mjs';
import {patchGatewayNonJsonResponse} from '../../build/patches/gateway-non-json.mjs';
import {patchGatewayResponsesErrors} from '../../build/patches/gateway-responses-errors.mjs';

// CliRelay v0.7.0 #1346/#1347/#1353 against the gateway that actually ships:
// the packaged ai-gateway bundle, patched in the same order as the esbuild plugin.
const require = createRequire(import.meta.url);
const original = readFileSync(require.resolve('@the-next-ai/ai-gateway'), 'utf8');
const patched = patchGatewayCodexOauthRefresh(patchGatewayNonJsonResponse(patchGatewayResponsesErrors(original).contents));
const ast = ts.createSourceFile('patched.js', patched, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const text = (node) => node.getText(ast);
const declarations = new Map();
for (const statement of ast.statements) {
  if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name) declarations.set(statement.name.text, statement);
  if (ts.isVariableStatement(statement)) {
    for (const declaration of statement.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name)) declarations.set(declaration.name.text, statement);
    }
  }
}
const topFunctions = ast.statements.filter((s) => ts.isFunctionDeclaration(s) && s.name);
const findFunction = (predicate, label) => {
  const matches = topFunctions.filter(predicate);
  assert.equal(matches.length, 1, `expected one ${label}`);
  return matches[0];
};
const nodes = (root, predicate) => {
  const found = [];
  (function walk(node) { if (predicate(node)) found.push(node); ts.forEachChild(node, walk); })(root);
  return found;
};

// Evaluate only the statements reachable from `roots`; `stubs` replace the
// named declarations (network dispatch, plugin executor, metrics).
function load(roots, stubs = {}) {
  const selected = new Set();
  const include = (statement) => {
    if (selected.has(statement)) return;
    selected.add(statement);
    (function walk(node) {
      if (ts.isIdentifier(node) && declarations.has(node.text) && !Object.hasOwn(stubs, node.text)
          && !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node)
          && !(ts.isPropertyAssignment(node.parent) && node.parent.name === node)) {
        include(declarations.get(node.text));
      }
      ts.forEachChild(node, walk);
    })(statement);
  };
  for (const root of roots) include(declarations.get(root));
  const sandbox = {fetch: (...args) => sandbox.fetchImpl(...args), require, Buffer, URL, Headers, Response, AbortController, TextEncoder, TextDecoder, setTimeout, clearTimeout, process, console, ...stubs};
  vm.createContext(sandbox);
  vm.runInContext(ast.statements.filter((s) => selected.has(s)).map(text).join('\n'), sandbox);
  return sandbox;
}

const syncPlugins = findFunction((fn) => fn.parameters.length === 2 && /\.unregister\(/.test(text(fn.body))
  && /\.register\([\w$]+,\{overwrite:!0\}\),[\w$]+\.add\(/.test(text(fn.body)), 'provider plugin config sync');
const applyPlugins = findFunction((fn) => text(fn.body).includes('forceCodexOauthRefreshOnce:e.forceCodexOauthRefreshOnce')
  && text(fn.body).includes('sourceAdapterKey:e.endpoint.sourceAdapterKey') && text(fn.body).includes('"provider_auth"'), 'OpenAI JSON provider plugin pass');
const retry = findFunction((fn) => text(fn.body).includes('Retrying once with forced provider auth refresh.')
  && text(fn.body).includes('e.endpoint.displayName'), 'OpenAI JSON forced-refresh retry');
const calledIn = (fn, predicate) => [...new Set(nodes(fn.body, (n) => ts.isCallExpression(n) && ts.isIdentifier(n.expression) && predicate(n))
  .map((n) => n.expression.text))];
const [executor] = calledIn(applyPlugins, (n) => n.parent && ts.isAwaitExpression(n.parent) && text(n).includes('operation:'));
const [metrics] = calledIn(applyPlugins, (n) => text(n).includes('outcome:"skipped"'));
const [matches] = calledIn(applyPlugins, (n) => ts.isPrefixUnaryExpression(n.parent));
const [dispatch] = calledIn(retry, (n) => ts.isAwaitExpression(n.parent) && n.arguments.length === 4);
const [cancelBody] = calledIn(retry, (n) => ts.isAwaitExpression(n.parent) && n.arguments.length === 1 && text(n.arguments[0]).endsWith('.value'));
for (const name of [executor, metrics, matches, dispatch, cancelBody]) assert.ok(name, 'gateway helper not found');

const tokenEndpoint = 'http://127.0.0.1:49170/oauth/token';
const pluginKey = 'config:ar-local-agent-codex-codex-oauth';

function jwt(payload) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({alg: 'none', typ: 'JWT'})}.${encode(payload)}.signature`;
}
const accessToken = (accountId, expiresInSeconds) => jwt({
  'https://api.openai.com/auth': {chatgpt_account_id: accountId},
  exp: Math.floor(Date.now() / 1000) + expiresInSeconds
});

function gateway(respond, dispatchImpl = async () => ({ok: true, value: new Response('{}', {status: 200})})) {
  const calls = [];
  const runtime = load([syncPlugins.name.text, applyPlugins.name.text, retry.name.text], {
    [executor]: async ({operation}) => ({ok: true, value: await operation()}),
    [metrics]: () => {},
    [matches]: () => true,
    [dispatch]: (...args) => dispatchImpl(...args),
    [cancelBody]: async () => {}
  });
  runtime.fetchImpl = async (input, init) => {
    assert.equal(String(input), tokenEndpoint);
    const body = JSON.parse(String(init?.body ?? '{}'));
    calls.push({body, headers: init?.headers});
    const {status, payload} = await respond(body, calls.length);
    return new Response(JSON.stringify(payload), {headers: {'content-type': 'application/json'}, status});
  };
  function plugin(codexOauth) {
    const registry = {plugins: new Map(), register(p) { this.plugins.set(p.key, p); }, unregister(key) { this.plugins.delete(key); }};
    const config = {plugins: [], providerPlugins: [{
      codexOauth: {authHeader: 'authorization', authScheme: 'Bearer', clientId: 'app_test_client', enabled: true, forceRefresh: false,
        refreshIfMissingAccessToken: true, required: true, requiredScopes: [], scope: 'openid profile email offline_access',
        timeoutMs: 2000, tokenEndpoint, ...codexOauth},
      enabled: true, key: 'ar-local-agent-codex-codex-oauth', providerName: 'Codex'
    }]};
    runtime[syncPlugins.name.text](registry, config);
    const registered = registry.plugins.get(pluginKey);
    assert.ok(registered?.authenticate);
    const requestContext = (extra = {}) => ({
      config, endpoint: {displayName: 'Responses', sourceAdapterKey: 'openai-responses', sourceProvider: 'openai'},
      model: 'gpt-5-codex', plugins: [registered],
      request: {headers: {}, log: {info() {}, warn() {}}},
      targetProvider: 'openai', targetProviderConfig: {name: 'Codex'}, ...extra
    });
    const upstreamRequest = () => ({body: {input: 'hi', model: 'gpt-5-codex'}, headers: {}, method: 'POST', url: 'https://api.openai.com/v1/responses'});
    return {
      authenticate: () => runtime[applyPlugins.name.text](requestContext(), upstreamRequest()),
      send: () => runtime[retry.name.text](requestContext(), upstreamRequest(), undefined, undefined)
    };
  }
  return {calls, plugin};
}

test('bundled gateway: concurrent requests with an expired token share one refresh, without scope', async () => {
  const refreshed = accessToken('acct-shared', 3600);
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const {calls, plugin} = gateway(async () => {
    await gate;
    return {payload: {access_token: refreshed, refresh_token: 'rt-shared-next'}, status: 200};
  });
  const {authenticate} = plugin({accessToken: accessToken('acct-shared', -600), accountId: 'acct-shared', refreshToken: 'rt-shared'});
  const pending = [authenticate(), authenticate(), authenticate()];
  await new Promise((resolve) => setTimeout(resolve, 10));
  release();
  const results = await Promise.all(pending);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].body, {client_id: 'app_test_client', grant_type: 'refresh_token', refresh_token: 'rt-shared'});
  assert.equal(calls[0].headers.accept, 'application/json');
  for (const result of results) {
    assert.equal(result.ok, true);
    assert.equal(result.value.headers.authorization, `Bearer ${refreshed}`);
  }
});

test('bundled gateway: a rejected refresh token is never resent and the client gets a codex login 401', async () => {
  const {calls, plugin} = gateway(async () => ({
    payload: {error: {code: 'refresh_token_reused', message: 'Your refresh token has already been used.'}}, status: 400
  }));
  const {authenticate} = plugin({accessToken: accessToken('acct-dead', -600), accountId: 'acct-dead', refreshToken: 'rt-dead'});
  for (let i = 0; i < 3; i += 1) {
    const result = await authenticate();
    assert.equal(result.ok, false);
    assert.equal(result.stage, 'provider_auth');
    assert.equal(result.status, 401);
    assert.equal(result.message, codexOauthReloginMessage);
  }
  assert.equal(calls.length, 1);
});

test('bundled gateway: after an upstream 401 the forced refresh does not resend a dead token', async () => {
  const validToken = accessToken('acct-valid', 3600);
  const upstream = [];
  const {calls, plugin} = gateway(
    async () => ({payload: {error: 'unauthorized'}, status: 401}),
    async (_context, request) => {
      upstream.push(request.headers.authorization);
      return {ok: true, value: new Response('{"error":"expired"}', {status: 401})};
    }
  );
  const {send} = plugin({accessToken: validToken, accountId: 'acct-valid', forceRefresh: true, refreshToken: 'rt-valid-but-dead'});
  const first = await send();
  assert.equal(first.ok, false);
  assert.equal(first.stage, 'provider_auth');
  assert.equal(first.status, 401);
  assert.equal(first.message, codexOauthReloginMessage);
  assert.equal(first.upstreamRequest.headers.authorization, `Bearer ${validToken}`);
  // The still-valid access token was tried once; the dead refresh token was sent once.
  assert.deepEqual(upstream, [`Bearer ${validToken}`]);
  assert.equal(calls.length, 1);
  const second = await send();
  assert.equal(second.status, 401);
  assert.equal(calls.length, 1);
});

test('bundled gateway: a new sign-in replaces remembered credentials whose refresh token was rejected', async () => {
  const fresh = accessToken('acct-relogin', 3600);
  const {calls, plugin} = gateway(async (body) => {
    if (body.refresh_token === 'rt-first') return {payload: {access_token: accessToken('acct-relogin', -600), refresh_token: 'rt-rotated'}, status: 200};
    if (body.refresh_token === 'rt-rotated') return {payload: {error: 'invalid_grant'}, status: 400};
    return {payload: {access_token: fresh, refresh_token: 'rt-new-next'}, status: 200};
  });
  const before = plugin({accessToken: accessToken('acct-relogin', -600), accountId: 'acct-relogin', refreshToken: 'rt-first'});
  assert.equal((await before.authenticate()).ok, true);
  assert.equal((await before.authenticate()).status, 401);
  const after = plugin({accessToken: accessToken('acct-relogin', -600), accountId: 'acct-relogin', refreshToken: 'rt-new'});
  const result = await after.authenticate();
  assert.equal(result.ok, true);
  assert.equal(result.value.headers.authorization, `Bearer ${fresh}`);
  assert.deepEqual(calls.map((call) => call.body.refresh_token), ['rt-first', 'rt-rotated', 'rt-new']);
});

test('bundled gateway: transient refresh failures are retried on the next request', async () => {
  const refreshed = accessToken('acct-transient', 3600);
  const {calls, plugin} = gateway(async (_body, count) => count === 1
    ? {payload: {error: 'server_error'}, status: 503}
    : {payload: {access_token: refreshed, refresh_token: 'rt-transient-next'}, status: 200});
  const {authenticate} = plugin({accountId: 'acct-transient', refreshToken: 'rt-transient'});
  const first = await authenticate();
  assert.equal(first.ok, false);
  assert.equal(first.status, 400);
  assert.match(first.message, /auth failed/);
  const second = await authenticate();
  assert.equal(second.ok, true);
  assert.equal(second.value.headers.authorization, `Bearer ${refreshed}`);
  assert.equal(calls.length, 2);
});

test('the patch applies once and fails the build when the upstream code changes', () => {
  assert.equal(patchGatewayCodexOauthRefresh(patched), patched);
  assert.throws(() => patchGatewayCodexOauthRefresh('export const changed = true'), /Review the upstream change/);
});
