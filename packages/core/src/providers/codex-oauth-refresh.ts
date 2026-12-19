import { createHash } from "node:crypto";
import { fetchWithSystemProxy } from "@agentrouter/core/proxy/system-proxy-fetch";

// Codex OAuth refresh shared by account checks and connectivity probes.
//
// Ported from CliRelay v0.7.0 (#1346 d57521cb, #1347 57dcb80d, #1353 13662786):
// - a token-endpoint 401, or an OAuth error such as invalid_grant or
//   refresh_token_reused, means the refresh token is permanently dead;
// - a dead refresh token is remembered by digest and never sent again, so a new
//   token (after `codex login`) is the only way out;
// - concurrent refreshes of one refresh token share a single request, because
//   OpenAI refresh tokens are single-use;
// - the request body matches the official Codex client and omits `scope`.

export const codexOauthReloginMessage = "Codex sign-in has expired or was revoked. Run `codex login` again.";

export const permanentCodexRefreshErrorCodes = [
  "refresh_token_reused",
  "invalid_refresh_token",
  "refresh_token_invalidated",
  "refresh_token_expired",
  "invalid_grant",
  "token_revoked",
  "account_deactivated",
  "app_session_terminated",
  "invalid_client",
  "unauthorized_client",
  "access_denied",
  "invalid_scope",
  "token has been revoked",
  "token has been expired"
] as const;

export type CodexOauthTokenRefreshInput = {
  clientId: string;
  refreshToken: string;
  timeoutMs: number;
  tokenEndpoint: string;
};

export type CodexOauthTokenRefreshResult = {
  accessToken: string;
  accountId?: string;
  expiresAtMs: number;
  idToken?: string;
  refreshToken: string;
  scope?: string;
};

export class CodexOauthReloginRequiredError extends Error {
  constructor() {
    super(codexOauthReloginMessage);
    this.name = "CodexOauthReloginRequiredError";
  }
}

const maxRememberedRefreshTokens = 500;
const refreshResultReuseSkewMs = 60_000;
const maxRotationHops = 3;
const completedRefreshes = new Map<string, CodexOauthTokenRefreshResult>();
const inFlightRefreshes = new Map<string, Promise<CodexOauthTokenRefreshResult>>();
const deadRefreshTokens = new Map<string, number>();

export function isPermanentCodexRefreshFailure(status: number, responseText: string): boolean {
  // Matches codex-rs: any 401 from the token endpoint rejects the session.
  if (status === 401) {
    return true;
  }
  const raw = responseText.toLowerCase();
  return permanentCodexRefreshErrorCodes.some((code) => raw.includes(code));
}

export function isCodexOauthReloginRequiredError(error: unknown): error is CodexOauthReloginRequiredError {
  return error instanceof CodexOauthReloginRequiredError;
}

export function isCodexRefreshTokenRejected(input: Pick<CodexOauthTokenRefreshInput, "clientId" | "refreshToken" | "tokenEndpoint">): boolean {
  return deadRefreshTokens.has(codexRefreshTokenKey(input));
}

export async function refreshCodexOauthToken(input: CodexOauthTokenRefreshInput): Promise<CodexOauthTokenRefreshResult> {
  return refreshCodexOauthTokenFollowingRotation(input, 0);
}

async function refreshCodexOauthTokenFollowingRotation(
  input: CodexOauthTokenRefreshInput,
  depth: number
): Promise<CodexOauthTokenRefreshResult> {
  const key = codexRefreshTokenKey(input);
  if (deadRefreshTokens.has(key)) {
    throw new CodexOauthReloginRequiredError();
  }

  const completed = completedRefreshes.get(key);
  if (completed && completed.expiresAtMs > Date.now() + refreshResultReuseSkewMs) {
    return completed;
  }
  if (completed && completed.refreshToken !== input.refreshToken && depth < maxRotationHops) {
    // This refresh token was already exchanged and is spent. Continue from the
    // token it was rotated to instead of sending a single-use token twice.
    const next = await refreshCodexOauthTokenFollowingRotation({ ...input, refreshToken: completed.refreshToken }, depth + 1);
    rememberCompletedRefresh(key, next);
    return next;
  }

  const inFlight = inFlightRefreshes.get(key);
  if (inFlight) {
    return inFlight;
  }

  const refresh = exchangeCodexRefreshToken(input, key).finally(() => {
    if (inFlightRefreshes.get(key) === refresh) {
      inFlightRefreshes.delete(key);
    }
  });
  inFlightRefreshes.set(key, refresh);
  return refresh;
}

export function resetCodexOauthRefreshStateForTest(): void {
  completedRefreshes.clear();
  inFlightRefreshes.clear();
  deadRefreshTokens.clear();
}

async function exchangeCodexRefreshToken(input: CodexOauthTokenRefreshInput, key: string): Promise<CodexOauthTokenRefreshResult> {
  const timeoutMs = Math.max(1, Number.isFinite(input.timeoutMs) ? input.timeoutMs : 1);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const now = Date.now();
  try {
    const response = await fetchWithSystemProxy(input.tokenEndpoint, {
      body: JSON.stringify({
        client_id: input.clientId,
        grant_type: "refresh_token",
        refresh_token: input.refreshToken
      }),
      headers: {
        accept: "application/json",
        "content-type": "application/json"
      },
      method: "POST",
      signal: controller.signal
    });
    const text = await response.text();
    const payload = parseJsonRecord(text);
    if (!response.ok) {
      if (isPermanentCodexRefreshFailure(response.status, text)) {
        rememberDeadRefreshToken(key);
        throw new CodexOauthReloginRequiredError();
      }
      throw new Error(`Codex OAuth token refresh returned HTTP ${response.status}${refreshErrorMessage(payload, text)}`);
    }
    if (!payload) {
      throw new Error("Codex OAuth token refresh returned an invalid JSON payload.");
    }
    const accessToken = readString(payload.access_token) || readString(payload.accessToken);
    if (!accessToken) {
      throw new Error("Codex OAuth token refresh did not return an access token.");
    }
    const result: CodexOauthTokenRefreshResult = {
      accessToken,
      accountId: readString(payload.account_id) || readString(payload.accountId),
      expiresAtMs: jwtExpiresAtMs(accessToken) ?? now + 30 * 60 * 1000,
      idToken: readString(payload.id_token) || readString(payload.idToken),
      refreshToken: readString(payload.refresh_token) || readString(payload.refreshToken) || input.refreshToken,
      scope: readString(payload.scope) || readString(payload.scopes)
    };
    rememberCompletedRefresh(key, result);
    return result;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error(`Codex OAuth token refresh timed out after ${timeoutMs}ms.`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function codexRefreshTokenKey(input: Pick<CodexOauthTokenRefreshInput, "clientId" | "refreshToken" | "tokenEndpoint">): string {
  return createHash("sha256")
    .update([input.tokenEndpoint, input.clientId, input.refreshToken].join("\n"))
    .digest("hex");
}

function rememberDeadRefreshToken(key: string): void {
  completedRefreshes.delete(key);
  deadRefreshTokens.delete(key);
  deadRefreshTokens.set(key, Date.now());
  pruneOldest(deadRefreshTokens);
}

function rememberCompletedRefresh(key: string, result: CodexOauthTokenRefreshResult): void {
  completedRefreshes.delete(key);
  completedRefreshes.set(key, result);
  pruneOldest(completedRefreshes);
}

function pruneOldest(map: Map<string, unknown>): void {
  while (map.size > maxRememberedRefreshTokens) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) {
      return;
    }
    map.delete(oldest);
  }
}

function refreshErrorMessage(payload: Record<string, unknown> | undefined, text: string): string {
  const error = payload?.error;
  const message =
    readString(payload?.error_description) ||
    (typeof error === "object" && error !== null ? readString((error as Record<string, unknown>).message) : readString(error)) ||
    readString(payload?.message) ||
    readableSnippet(text);
  return message ? `: ${message}` : "";
}

function readableSnippet(text: string): string | undefined {
  const compact = text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  if (!compact) {
    return undefined;
  }
  return compact.length > 160 ? `${compact.slice(0, 157)}...` : compact;
}

function jwtExpiresAtMs(token: string): number | undefined {
  const [, payload] = token.split(".");
  if (!payload) {
    return undefined;
  }
  try {
    const decoded = JSON.parse(Buffer.from(payload.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")) as unknown;
    const exp = typeof decoded === "object" && decoded !== null ? (decoded as Record<string, unknown>).exp : undefined;
    return typeof exp === "number" && Number.isFinite(exp) && exp > 0 ? exp * 1000 : undefined;
  } catch {
    return undefined;
  }
}

function parseJsonRecord(text: string): Record<string, unknown> | undefined {
  try {
    const payload = JSON.parse(text) as unknown;
    return typeof payload === "object" && payload !== null && !Array.isArray(payload)
      ? payload as Record<string, unknown>
      : undefined;
  } catch {
    return undefined;
  }
}

function readString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
