import assert from "node:assert/strict";
import test from "node:test";
import { parse } from "smol-toml";
import { isEmptyCodexConfig, parseTomlTableHeader, restoreCodexOwnedConfig } from "@agentrouter/core/agents/codex/config-restore.ts";

// Mirrors what the Codex takeover writer in profiles/service.ts owns.
const shape = {
  markerLinePrefixes: ["# AgentRouter configured model = "],
  markerLines: [
    "# BEGIN AgentRouter managed profile",
    "# END AgentRouter managed profile",
    "# BEGIN AgentRouter managed Codex provider",
    "# END AgentRouter managed Codex provider",
    "# BEGIN AgentRouter managed ToolHub MCP",
    "# END AgentRouter managed ToolHub MCP",
    "# BEGIN AgentRouter managed Context Archive MCP",
    "# END AgentRouter managed Context Archive MCP"
  ],
  mcpServerNames: ["ar-toolhub", "ar-context-archive"],
  profileIds: ["claude-code-router"],
  providerBlockStart: "# BEGIN AgentRouter managed Codex provider",
  providerIds: ["claude-code-router"],
  rootKeys: ["model", "model_catalog_json", "model_provider", "show_all_sessions"]
};

const original = [
  'model = "gpt-5.5"',
  'model_provider = "openai-custom"',
  'approval_policy = "on-request"',
  "",
  "[model_providers.openai-custom]",
  'name = "My OpenAI"',
  'base_url = "https://api.example.test/v1"',
  "",
  "[mcp_servers.docs]",
  'command = "docs-mcp"',
  ""
].join("\n");

function managedConfig(extraRoot = "", extraTables = "") {
  return [
    "# BEGIN AgentRouter managed profile",
    'model_provider = "claude-code-router"',
    'model = "Provider/model"',
    'model_catalog_json = "/tmp/ar/catalog.json"',
    '# AgentRouter configured model = "Provider/model"',
    "show_all_sessions = true",
    "# END AgentRouter managed profile",
    'approval_policy = "on-request"',
    extraRoot,
    "",
    "[model_providers.openai-custom]",
    'name = "My OpenAI"',
    'base_url = "https://api.example.test/v1"',
    "",
    "[mcp_servers.docs]",
    'command = "docs-mcp"',
    extraTables,
    "",
    "# BEGIN AgentRouter managed Codex provider",
    "[model_providers.claude-code-router]",
    'name = "AgentRouter"',
    'base_url = "http://127.0.0.1:3456/v1"',
    'experimental_bearer_token = "ar-test-token"',
    'wire_api = "responses"',
    "# END AgentRouter managed Codex provider",
    "",
    "# BEGIN AgentRouter managed ToolHub MCP",
    "[mcp_servers.ar-toolhub]",
    'command = "node"',
    'args = ["/tmp/ar/bin/toolhub-mcp.js"]',
    "",
    "[mcp_servers.ar-toolhub.env]",
    'TOOLHUB_OPENAI_API_KEY = "ar-test-token"',
    "# END AgentRouter managed ToolHub MCP",
    "",
    "# BEGIN AgentRouter managed Context Archive MCP",
    '[mcp_servers."ar-context-archive"]',
    'url = "http://127.0.0.1:3456/mcp/context-archive"',
    "startup_timeout_sec = 10",
    "tool_timeout_sec = 60",
    "# END AgentRouter managed Context Archive MCP",
    ""
  ].join("\n");
}

test("Codex restore returns the snapshot verbatim when nothing changed during the takeover", () => {
  assert.equal(restoreCodexOwnedConfig(managedConfig(), original, shape), original);
});

test("Codex restore keeps MCP servers and project trust added during the takeover", () => {
  // Codex appends new tables after the last table, i.e. inside AgentRouter's last
  // marker block; ownership must follow table paths, not marker regions.
  const current = managedConfig('model_reasoning_effort = "high"', [
    "",
    "[mcp_servers.user-search]",
    'command = "search-mcp"',
    'args = ["--stdio"]'
  ].join("\n")).replace(
    "# END AgentRouter managed Context Archive MCP",
    [
      '[projects."/Users/me/work/app"]',
      'trust_level = "trusted"',
      "",
      "[notice]",
      "hide_full_access_warning = true",
      "# END AgentRouter managed Context Archive MCP"
    ].join("\n")
  );

  const restored = restoreCodexOwnedConfig(current, original, shape);
  const parsed = parse(restored);

  assert.equal(parsed.model, "gpt-5.5");
  assert.equal(parsed.model_provider, "openai-custom");
  assert.equal(parsed.model_catalog_json, undefined);
  assert.equal(parsed.show_all_sessions, undefined);
  assert.equal(parsed.model_reasoning_effort, "high");
  assert.equal(parsed.approval_policy, "on-request");
  assert.deepEqual(Object.keys(parsed.model_providers), ["openai-custom"]);
  assert.deepEqual(Object.keys(parsed.mcp_servers).sort(), ["docs", "user-search"]);
  assert.deepEqual(parsed.mcp_servers["user-search"], { args: ["--stdio"], command: "search-mcp" });
  assert.equal(parsed.projects["/Users/me/work/app"].trust_level, "trusted");
  assert.equal(parsed.notice.hide_full_access_warning, true);
  assert.equal(restored.includes("AgentRouter"), false);
  assert.equal(restored.includes("ar-test-token"), false);
  assert.match(restored, /^model = "gpt-5\.5"\nmodel_provider = "openai-custom"\n/);
});

test("Codex restore removes AgentRouter root keys that the snapshot did not have", () => {
  const current = managedConfig().concat('\n[projects."/repo"]\ntrust_level = "trusted"\n');
  const restored = restoreCodexOwnedConfig(current, 'approval_policy = "never"\nsandbox_mode = "read-only"\n', shape);
  const parsed = parse(restored);

  for (const key of shape.rootKeys) {
    assert.equal(Object.hasOwn(parsed, key), false, key);
  }
  // Keys outside AgentRouter's set keep their current value, not the snapshot's.
  assert.equal(parsed.approval_policy, "on-request");
  assert.equal(parsed.sandbox_mode, undefined);
  assert.equal(parsed.projects["/repo"].trust_level, "trusted");
  assert.equal(parsed.model_providers["claude-code-router"], undefined);
  assert.equal(parsed.mcp_servers["ar-toolhub"], undefined);
  assert.equal(parsed.mcp_servers["ar-context-archive"], undefined);
});

test("Codex restore drops a provider table written under a previous AgentRouter provider id", () => {
  const current = managedConfig()
    .replace("[model_providers.claude-code-router]", "[model_providers.ar-old-id]")
    .concat('\n[projects."/repo"]\ntrust_level = "trusted"\n');
  const parsed = parse(restoreCodexOwnedConfig(current, original, shape));

  assert.deepEqual(Object.keys(parsed.model_providers), ["openai-custom"]);
  assert.equal(parsed.projects["/repo"].trust_level, "trusted");
});

test("Codex restore puts back a profile table the takeover moved out of config.toml", () => {
  const withProfile = `${original}\n[profiles.claude-code-router]\nmodel = "o3"\n`;
  const current = managedConfig().concat('\n[projects."/repo"]\ntrust_level = "trusted"\n');
  const parsed = parse(restoreCodexOwnedConfig(current, withProfile, shape));

  assert.equal(parsed.profiles["claude-code-router"].model, "o3");
  assert.equal(parsed.projects["/repo"].trust_level, "trusted");
});

test("Codex restore keeps comments that sit above the table after an AgentRouter block", () => {
  const current = managedConfig().replace(
    "# END AgentRouter managed Codex provider\n",
    "# END AgentRouter managed Codex provider\n\n# Trusted checkout\n[projects.\"/repo\"]\ntrust_level = \"trusted\"\n"
  );
  const restored = restoreCodexOwnedConfig(current, original, shape);

  assert.match(restored, /# Trusted checkout\n\[projects\."\/repo"\]\ntrust_level = "trusted"/);
});

test("Codex restore falls back to the whole snapshot when the current file cannot be parsed", () => {
  const current = `${managedConfig()}\n[projects."/repo"\ntrust_level = \n`;
  assert.equal(restoreCodexOwnedConfig(current, original, shape), original);
});

test("Codex restore falls back to the whole snapshot when the snapshot cannot be parsed", () => {
  const brokenOriginal = "not toml at all\n";
  assert.equal(restoreCodexOwnedConfig(managedConfig(), brokenOriginal, shape), brokenOriginal);
});

test("Codex restore ignores header-like lines inside multi-line strings", () => {
  const current = managedConfig().concat([
    "",
    "[mcp_servers.user-notes]",
    'command = "notes"',
    'description = """',
    "[model_providers.claude-code-router]",
    '"""',
    ""
  ].join("\n"));
  const parsed = parse(restoreCodexOwnedConfig(current, original, shape));

  assert.equal(parsed.mcp_servers["user-notes"].description, "[model_providers.claude-code-router]\n");
  assert.deepEqual(Object.keys(parsed.model_providers), ["openai-custom"]);
});

test("Codex restore without an original file keeps only what was added during the takeover", () => {
  assert.equal(restoreCodexOwnedConfig(managedConfig().replace(/approval_policy.*\n/, ""), "", shape)
    .includes("[mcp_servers.docs]"), true);
  const onlyManaged = [
    "# BEGIN AgentRouter managed profile",
    'model_provider = "claude-code-router"',
    'model = "Provider/model"',
    "# END AgentRouter managed profile",
    "",
    "# BEGIN AgentRouter managed Codex provider",
    "[model_providers.claude-code-router]",
    'name = "AgentRouter"',
    "# END AgentRouter managed Codex provider",
    ""
  ].join("\n");
  const remaining = restoreCodexOwnedConfig(onlyManaged, "", shape);
  assert.equal(remaining, "");
  assert.equal(isEmptyCodexConfig(remaining), true);
  assert.equal(isEmptyCodexConfig('[projects."/repo"]\ntrust_level = "trusted"\n'), false);
});

test("TOML table header parser handles quoted, dotted and array headers", () => {
  assert.deepEqual(parseTomlTableHeader('[projects."/Users/me/a.b"]'), ["projects", "/Users/me/a.b"]);
  assert.deepEqual(parseTomlTableHeader("  [ mcp_servers . 'x y' . env ] # note"), ["mcp_servers", "x y", "env"]);
  assert.deepEqual(parseTomlTableHeader("[[profiles.list]]"), ["profiles", "list"]);
  assert.equal(parseTomlTableHeader('  ["a", "b"],'), undefined);
  assert.equal(parseTomlTableHeader('model = "x"'), undefined);
});
