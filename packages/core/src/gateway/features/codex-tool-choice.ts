import type { IncomingHttpHeaders } from "node:http";
import { parseJsonObjectSafe, serializeJsonBody } from "@agentrouter/core/gateway/http/body";
import { readHeader } from "@agentrouter/core/gateway/http/io";
import { requestProtocolForPath } from "@agentrouter/core/routing/protocol-endpoints";

/**
 * Codex compacts locally for third-party providers with a request that carries
 * `tools: []`, `tool_choice: "auto"` and `parallel_tool_calls: false`. Strict
 * upstreams reject a tool_choice without tools, and the session can no longer
 * continue. "auto" is the default, so without tools neither field has a meaning.
 */
export function omitCodexToolChoiceWithoutTools(input: {
  body: Record<string, unknown>;
  headers: IncomingHttpHeaders;
  method: string;
  path: string;
}): Record<string, unknown> | undefined {
  const { body } = input;
  if (
    (input.method || "GET").toUpperCase() !== "POST" ||
    requestProtocolForPath(input.path) !== "openai_responses" ||
    !readHeader(input.headers["user-agent"])?.toLowerCase().includes("codex") ||
    body.tool_choice !== "auto" ||
    (body.tools !== undefined && !(Array.isArray(body.tools) && body.tools.length === 0))
  ) {
    return undefined;
  }
  const { parallel_tool_calls: _parallelToolCalls, tool_choice: _toolChoice, ...rest } = body;
  return rest;
}

export function prepareCodexToolChoiceRequest(input: {
  body?: Buffer;
  headers: IncomingHttpHeaders;
  method: string;
  path: string;
}): Buffer | undefined {
  // Cheap reject before parsing: ordinary turns always carry tools.
  if (!input.body?.includes('"tool_choice"')) {
    return undefined;
  }
  const body = parseJsonObjectSafe(input.body);
  const next = body && omitCodexToolChoiceWithoutTools({ ...input, body });
  return next ? serializeJsonBody(next) : undefined;
}
