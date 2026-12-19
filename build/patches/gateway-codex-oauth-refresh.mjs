import ts from 'typescript';

// Codex OAuth refresh fixes for ai-gateway 1.0.21 (dist/index.js), applied at
// bundle time like the other gateway patches; node_modules is never mutated.
// Ported from CliRelay v0.7.0 (#1346 d57521cb, #1347 57dcb80d, #1353 13662786)
// and kept in step with vendor/ai-gateway/src/provider/plugins.ts:
// - a token-endpoint 401, or an OAuth error such as invalid_grant or
//   refresh_token_reused, marks the refresh token as permanently rejected and
//   it is never sent again;
// - concurrent refreshes of one refresh token share one request, and an
//   exchanged token reuses its result or continues from its rotated token;
// - a still-valid access token keeps working after a rejected refresh; with
//   none left the request fails with a 401 asking for `codex login`, including
//   the forced refresh after an upstream 401;
// - refresh requests omit `scope`, like the official Codex client.

export const codexOauthReloginMessage = 'Codex sign-in has expired or was revoked. Run `codex login` again.';
export const codexOauthPatchMarker = '__arCodexOauthRefresh';

const helperName = codexOauthPatchMarker;

function fail(message) {
  throw new Error(`Gateway Codex OAuth patch: ${message} Review the upstream change.`);
}

// Matches the gateway's access-token expiry skew (codexOauthTokenRefreshSkewSeconds).
const refreshSkewSeconds = 60;

function helperSource() {
  return `var ${helperName}=(()=>{
  const crypto=require("node:crypto");
  const permanentCodes=["refresh_token_reused","invalid_refresh_token","refresh_token_invalidated","refresh_token_expired","invalid_grant","token_revoked","account_deactivated","app_session_terminated","invalid_client","unauthorized_client","access_denied","invalid_scope","token has been revoked","token has been expired"];
  const maxRemembered=500,maxRotationHops=3,uninspectableReuseMs=60000,skewMs=${refreshSkewSeconds}*1000;
  const inFlight=new Map(),completed=new Map(),rejected=new Map();
  const key=(config,token)=>crypto.createHash("sha256").update([config.tokenEndpoint,config.clientId,token].join("\\n")).digest("hex");
  const normalize=(value)=>typeof value==="string"&&value.trim()?value.trim():void 0;
  const prune=(map)=>{while(map.size>maxRemembered){const oldest=map.keys().next().value;if(oldest===void 0)return;map.delete(oldest);}};
  const remember=(k,result)=>{completed.delete(k);completed.set(k,{result,completedAtMs:Date.now()});prune(completed);};
  const jwtExp=(token)=>{try{const part=token.split(".")[1];if(!part)return void 0;const claims=JSON.parse(Buffer.from(part.replace(/-/g,"+").replace(/_/g,"/"),"base64").toString("utf8"));return typeof claims?.exp==="number"&&Number.isFinite(claims.exp)?claims.exp:void 0;}catch{return void 0;}};
  const reusable=(entry,staleAccessToken)=>{const accessToken=normalize(entry.result.accessToken);if(!accessToken||accessToken===staleAccessToken)return false;const exp=jwtExp(accessToken);if(exp!==void 0)return exp*1000>Date.now()+skewMs;return Date.now()-entry.completedAtMs<uninspectableReuseMs;};
  const isPermanent=(status,text)=>{if(status===401)return true;const raw=String(text||"").toLowerCase();return permanentCodes.some((code)=>raw.includes(code));};
  const isRejected=(config,token)=>Boolean(token)&&rejected.has(key(config,token));
  const log=(logger,context,level,message,fields)=>{try{logger(context,level,message,fields);}catch{}};
  async function refresh(exchange,logger,section,config,token,context,options,hop=0){
    const k=key(config,token);
    if(rejected.has(k)){log(logger,context,"info","Codex OAuth refresh token was rejected earlier; not sending it again.",{section});return{ok:false,error:section+" refresh token was rejected by the token endpoint.",permanent:true};}
    const done=completed.get(k);
    if(done){
      if(reusable(done,options.staleAccessToken)){log(logger,context,"info","Codex OAuth refresh token was already exchanged; reusing the result.",{section});return{ok:true,value:done.result};}
      const rotated=normalize(done.result.refreshToken);
      if(rotated&&rotated!==token&&hop<maxRotationHops){const next=await refresh(exchange,logger,section,config,rotated,context,options,hop+1);if(next.ok)remember(k,next.value);return next;}
    }
    const pending=inFlight.get(k);
    if(pending){log(logger,context,"info","Codex OAuth token refresh already in flight; waiting for it.",{section});return pending;}
    const request=Promise.resolve().then(()=>exchange(section,config,token,context)).then((outcome)=>{
      if(outcome.ok)remember(k,outcome.value);
      else if(outcome.permanent){completed.delete(k);rejected.delete(k);rejected.set(k,Date.now());prune(rejected);}
      return outcome;
    }).finally(()=>{if(inFlight.get(k)===request)inFlight.delete(k);});
    inFlight.set(k,request);
    return request;
  }
  // Remembered credentials whose refresh token was rejected give way to newer configured ones.
  const usableStoredState=(state,configuredRefreshToken,config)=>state&&state.refreshToken&&configuredRefreshToken&&state.refreshToken!==configuredRefreshToken&&isRejected(config,state.refreshToken)&&!isRejected(config,configuredRefreshToken)?void 0:state;
  const reset=()=>{inFlight.clear();completed.clear();rejected.clear();};
  return{refresh,isPermanent,isRejected,usableStoredState,reset,reloginMessage:${JSON.stringify(codexOauthReloginMessage)}};
})();
`;
}

export function patchGatewayCodexOauthRefresh(source) {
  if (source.includes(helperName)) return source;
  const ast = ts.createSourceFile('gateway.js', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const text = (node) => node.getText(ast);
  const functions = [];
  (function visit(node) {
    if (ts.isFunctionDeclaration(node) && node.body && node.name) functions.push(node);
    ts.forEachChild(node, visit);
  })(ast);
  const unique = (predicate, label) => {
    const matches = functions.filter(predicate);
    if (matches.length !== 1) fail(`expected one ${label}, found ${matches.length}.`);
    return matches[0];
  };
  const find = (root, predicate) => {
    const found = [];
    (function walk(node) {
      if (predicate(node)) found.push(node);
      ts.forEachChild(node, walk);
    })(root);
    return found;
  };
  const one = (root, predicate, label) => {
    const found = find(root, predicate);
    if (found.length !== 1) fail(`expected one ${label}, found ${found.length}.`);
    return found[0];
  };
  const isString = (node, value) => node && ts.isStringLiteral(node) && node.text === value;
  const property = (literal, name) => literal.properties.find((p) => p.name && ts.isIdentifier(p.name) && p.name.text === name);
  const edits = [];
  const replace = (node, replacement) => edits.push({ start: node.getStart(ast), end: node.end, text: replacement });
  const insertBefore = (node, insertion) => edits.push({ start: node.getStart(ast), end: node.getStart(ast), text: insertion });

  // 1. The token exchange: drop `scope`, report permanent failures, and route
  //    every call through the shared refresh state.
  const exchange = unique(
    (fn) => text(fn.body).includes('"Requesting Codex OAuth token refresh."') && fn.parameters.length === 4,
    'Codex OAuth token refresh function'
  );
  const requestLog = one(
    exchange.body,
    (n) => ts.isCallExpression(n) && n.arguments.some((a) => isString(a, 'Requesting Codex OAuth token refresh.')),
    'refresh log call'
  );
  if (!ts.isIdentifier(requestLog.expression)) fail('refresh logger changed.');
  const logger = requestLog.expression.text;
  const fetchCall = one(
    exchange.body,
    (n) => ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'fetch',
    'token endpoint fetch'
  );
  const fetchInit = fetchCall.arguments[1];
  if (!fetchInit || !ts.isObjectLiteralExpression(fetchInit)) fail('token endpoint fetch options changed.');
  const headers = property(fetchInit, 'headers');
  if (!headers || !ts.isObjectLiteralExpression(headers.initializer)) fail('token endpoint headers changed.');
  replace(headers.initializer, `{accept:"application/json",${headers.initializer.properties.map(text).join(',')}}`);
  const bodyProperty = property(fetchInit, 'body');
  const bodyLiteral = bodyProperty && ts.isCallExpression(bodyProperty.initializer) ? bodyProperty.initializer.arguments[0] : undefined;
  if (!bodyLiteral || !ts.isObjectLiteralExpression(bodyLiteral) || !property(bodyLiteral, 'refresh_token')) fail('token endpoint body changed.');
  const kept = bodyLiteral.properties.filter((p) => !(p.name && ts.isIdentifier(p.name) && p.name.text === 'scope'));
  if (kept.length !== bodyLiteral.properties.length - 1) fail('token endpoint body no longer sends scope.');
  replace(bodyLiteral, `{${kept.map(text).join(',')}}`);
  const responseDeclaration = one(
    exchange.body,
    (n) => ts.isVariableDeclaration(n) && n.initializer && ts.isAwaitExpression(n.initializer) && n.initializer.expression === fetchCall,
    'token endpoint response'
  );
  const response = text(responseDeclaration.name);
  const responseTextDeclaration = one(
    exchange.body,
    (n) => ts.isVariableDeclaration(n) && n.initializer && text(n.initializer) === `await ${response}.text()`,
    'token endpoint response text'
  );
  const responseText = text(responseTextDeclaration.name);
  const httpFailure = one(
    exchange.body,
    (n) => ts.isIfStatement(n) && text(n.expression) === `!${response}.ok`,
    'token endpoint HTTP failure branch'
  );
  const failureReturn = one(httpFailure.thenStatement, ts.isReturnStatement, 'HTTP failure return');
  if (!failureReturn.expression) fail('HTTP failure return changed.');
  replace(
    failureReturn.expression,
    `Object.assign((${text(failureReturn.expression)}),{permanent:${helperName}.isPermanent(${response}.status,${responseText})})`
  );

  // 2. The authentication flow: give way to newer credentials, pass the stale
  //    access token, and return a sign-in 401 once the refresh token is dead.
  const authenticate = unique(
    (fn) => text(fn.body).includes('"Codex OAuth token refresh failed and access token is required."'),
    'Codex OAuth authentication function'
  );
  const refreshCall = one(
    authenticate.body,
    (n) => ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === exchange.name.text,
    'token refresh call'
  );
  if (refreshCall.arguments.length !== 4) fail('token refresh call changed.');
  const [section, codexOauth, , context] = refreshCall.arguments.map(text);
  const outcomeDeclaration = one(
    authenticate.body,
    (n) => ts.isVariableDeclaration(n) && n.initializer && ts.isAwaitExpression(n.initializer) && n.initializer.expression === refreshCall,
    'refresh outcome'
  );
  const outcome = text(outcomeDeclaration.name);
  const accessAssignment = one(
    authenticate.body,
    (n) => ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken
      && ts.isBinaryExpression(n.right) && text(n.right.left) === `${outcome}.value.accessToken`,
    'refreshed access token assignment'
  );
  const accessToken = text(accessAssignment.left);
  const expiredCheck = one(
    authenticate.body,
    (n) => ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
      && text(n.right).includes('"access_token_expired"'),
    'access token expiry check'
  );
  if (!/^[\w$]+\?\.isExpired$/.test(text(expiredCheck.left))) fail('access token expiry check changed.');
  const tokenAnalysis = text(expiredCheck.left).slice(0, -'?.isExpired'.length);
  const outcomeBranch = one(
    authenticate.body,
    (n) => ts.isIfStatement(n) && text(n.expression) === `${outcome}.ok`,
    'refresh outcome branch'
  );
  if (!outcomeBranch.elseStatement) fail('refresh failure branch changed.');
  replace(outcomeBranch.elseStatement, `{
    if (${outcome}.permanent && !(Boolean(${accessToken}) && !${tokenAnalysis}?.isExpired && !${context}.forceCodexOauthRefreshOnce) && (${codexOauth}.required || ${context}.forceCodexOauthRefreshOnce)) {
      try { ${logger}(${context},"warn","Codex OAuth refresh token was rejected; sign-in is required.",{section:${section},reason:${outcome}.error}); } catch {}
      return {ok:false,error:${helperName}.reloginMessage,status:401};
    }
    ${text(outcomeBranch.elseStatement)}
  }`);
  replace(
    refreshCall,
    `${helperName}.refresh(${exchange.name.text},${logger},${refreshCall.arguments.map(text).join(',')},{staleAccessToken:${context}.forceCodexOauthRefreshOnce?${accessToken}:void 0})`
  );
  const configuredCredentials = one(
    authenticate.body,
    (n) => ts.isVariableDeclarationList(n) && n.declarations.some((d) => d.initializer && ts.isObjectLiteralExpression(d.initializer)
      && ['accessToken', 'refreshToken', 'accountId'].every((name) => property(d.initializer, name))),
    'configured credential declaration'
  );
  const credentialIndex = configuredCredentials.declarations.findIndex((d) => d.initializer && ts.isObjectLiteralExpression(d.initializer)
    && property(d.initializer, 'refreshToken'));
  const credentials = configuredCredentials.declarations[credentialIndex];
  const storedState = configuredCredentials.declarations[credentialIndex + 1];
  if (!storedState?.initializer || !ts.isCallExpression(storedState.initializer)
      || !storedState.initializer.arguments.some((a) => text(a) === text(credentials.name))) {
    fail('stored credential lookup changed.');
  }
  const configuredRefreshToken = property(credentials.initializer, 'refreshToken');
  if (!ts.isPropertyAssignment(configuredRefreshToken)) fail('configured refresh token changed.');
  replace(
    storedState.initializer,
    `${helperName}.usableStoredState(${text(storedState.initializer)},${text(configuredRefreshToken.initializer)},${codexOauth})`
  );

  // 3. Provider auth failures: a plugin result that carries a status is an
  //    error meant for the client.
  const pluginFailures = find(ast, (n) => ts.isObjectLiteralExpression(n)
    && isString(property(n, 'stage')?.initializer, 'provider_auth')
    && text(property(n, 'status')?.initializer ?? n) === '400'
    && property(n, 'message') && ts.isTemplateExpression(property(n, 'message').initializer)
    && /\.value\?\.error\|\|"unknown error"$/.test(text(property(n, 'message').initializer.templateSpans.at(-1).expression)));
  if (pluginFailures.length !== 2) fail(`expected two provider auth failure results, found ${pluginFailures.length}.`);
  for (const failure of pluginFailures) {
    const template = property(failure, 'message').initializer;
    const result = text(template.templateSpans.at(-1).expression).replace(/\?\.error\|\|"unknown error"$/, '');
    replace(property(failure, 'status').initializer, `(${result}?.status??400)`);
    replace(template, `(${result}?.status!==void 0?${result}.error:${text(template)})`);
  }

  // 4. Forced refresh after an upstream 401: a sign-in failure is returned
  //    instead of the bare upstream 401.
  const retries = functions.filter((fn) => text(fn.body).includes('Retrying once with forced provider auth refresh.'));
  if (retries.length !== 2) fail(`expected two forced-refresh retries, found ${retries.length}.`);
  for (const retry of retries) {
    const requestContext = text(retry.parameters[0].name);
    const forced = one(
      retry.body,
      (n) => ts.isVariableDeclaration(n) && n.initializer && ts.isAwaitExpression(n.initializer)
        && text(n.initializer).includes('forceCodexOauthRefreshOnce:!0'),
      'forced provider auth result'
    );
    const forcedResult = text(forced.name);
    const forcedFailure = one(retry.body, (n) => ts.isIfStatement(n) && text(n.expression) === `!${forcedResult}.ok`, 'forced refresh failure branch');
    const statusCheck = one(retry.body, (n) => ts.isIfStatement(n) && /^[\w$]+\.value\.status!==401$/.test(text(n.expression)), 'upstream 401 check');
    const initialResponse = text(statusCheck.expression).split('.')[0];
    const passthrough = one(statusCheck.thenStatement, ts.isObjectLiteralExpression, 'initial upstream result');
    const initialRequest = property(passthrough, 'upstreamRequest');
    if (!initialRequest || !ts.isPropertyAssignment(initialRequest)) fail('initial upstream request changed.');
    const cancel = find(retry.body, (n) => ts.isAwaitExpression(n) && ts.isCallExpression(n.expression)
      && ts.isIdentifier(n.expression.expression) && text(n.expression).endsWith(`(${initialResponse}.value)`));
    if (cancel.length < 1) fail('upstream response cancellation changed.');
    const cancelBody = cancel[0].expression.expression.text;
    insertBefore(forcedFailure, `if(!${forcedResult}.ok&&${forcedResult}.stage==="provider_auth"&&${forcedResult}.status===401){
      ${requestContext}.request.log.warn({provider:${requestContext}.targetProvider,providerName:${requestContext}.targetProviderConfig?.name,details:${forcedResult}.message},"Provider auth needs a new sign-in after upstream 401.");
      await ${cancelBody}(${initialResponse}.value);
      return {...${forcedResult},upstreamRequest:${text(initialRequest.initializer)}};
    }`);
  }

  let result = source;
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    result = result.slice(0, edit.start) + edit.text + result.slice(edit.end);
  }
  const prologue = result.startsWith('"use strict";') ? '"use strict";' : '';
  return prologue + helperSource() + result.slice(prologue.length);
}
