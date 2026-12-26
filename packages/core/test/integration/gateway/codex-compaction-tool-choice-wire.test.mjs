import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { createDefaultAppConfig } from "@agentrouter/core/config/default-config.ts";
import { compileCoreGatewayConfig } from "@agentrouter/core/gateway/core-runtime/config-compiler.ts";
import { ClaudeCodeRouterPlugin } from "@agentrouter/core/gateway/claude-code-router-plugin.ts";
import { GatewayRequestPipeline } from "@agentrouter/core/gateway/request/pipeline.ts";

const entry = path.resolve("node_modules/@the-next-ai/ai-gateway/dist/index.js");

// Request shape captured from Codex 0.169 with a third-party provider.
test("Codex local compaction reaches third-party upstreams without a tool_choice in both gateway modes", { timeout: 30000 }, async () => {
  const root = mkdtempSync(path.join(tmpdir(), "ar-codex-compact-"));
  const calls = [];
  const upstream = createServer(async (req, res) => {
    const body = await readJson(req);
    calls.push(body);
    const payload = req.url.endsWith("/responses")
      ? { id: "resp", object: "response", model: body.model, status: "completed", output: [] }
      : { id: "chat", object: "chat.completion", model: body.model, choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "summary" } }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } };
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(payload));
  });
  try {
    const url = await listen(upstream);
    const config = createDefaultAppConfig();
    config.observability.requestLogs = false;
    const capability = (type) => ({ type, baseUrl: `${url}/v1`, source: "manual" });
    config.Providers = [
      { name: "chat", models: ["glm-5.4"], api_key: "key", capabilities: [capability("openai_chat_completions")] },
      { name: "native", models: ["gpt-x"], api_key: "key", capabilities: [capability("openai_responses")] }
    ];
    config.APIKEYS = [{ createdAt: new Date(0).toISOString(), id: "profile:cx", key: "cx-key" }];
    config.profile.enabled = true;
    config.profile.profiles = [{ agent: "codex", id: "cx", name: "CX", scope: "agentrouter", enabled: true, model: "chat/glm-5.4" }];

    for (const publicGatewayMode of [true, false]) {
      const compiled = await compileCoreGatewayConfig(config, "trace", "billing", "auth", undefined, undefined, { publicGatewayMode });
      const router = compiled.plugins.find((plugin) => plugin.key === "ar-router");
      router.modulePath = path.resolve(__dirname, "../../../runtime/router-plugin.js");
      const gateway = await startGateway(root, { providers: compiled.providers, plugins: [router] });
      let host;
      try {
        let endpoint = gateway.url;
        if (!publicGatewayMode) {
          const plugin = new ClaudeCodeRouterPlugin(config);
          const pipeline = new GatewayRequestPipeline({
            getConfig: () => config, getPlugin: () => plugin, getCoreAuthToken: () => "auth",
            getBrowserWebSearchMcpIntegration: () => undefined,
            getStatus: () => ({ coreEndpoint: gateway.url, endpoint: "http://127.0.0.1" })
          });
          host = createServer((req, res) => {
            void pipeline.proxyRequest(req, res, req.url, config.APIKEYS[0]).catch((error) => { res.writeHead(500).end(String(error)); });
          });
          endpoint = await listen(host);
        }
        const send = async (body, userAgent = "codex_exec/0.169.0") => {
          const response = await fetch(`${endpoint}/v1/responses`, {
            method: "POST",
            headers: { authorization: "Bearer cx-key", "content-type": "application/json", "user-agent": userAgent },
            body: JSON.stringify({ input: "Compact the history.", tool_choice: "auto", parallel_tool_calls: false, ...body })
          });
          assert.equal(response.status, 200, await response.clone().text());
          return calls.at(-1);
        };
        for (const model of ["native/gpt-x", "chat/glm-5.4"]) {
          const label = `${model} public=${publicGatewayMode}`;
          const compact = await send({ model, tools: [] });
          assert.equal("tool_choice" in compact, false, label);
          assert.equal("parallel_tool_calls" in compact, false, label);
          const turn = await send({ model, tools: [{ type: "function", name: "exec_command", parameters: { type: "object", properties: {} } }] });
          assert.equal(turn.tool_choice, "auto", `${label}: ordinary turns are unchanged`);
          assert.equal(turn.tools.length, 1, label);
        }
        const other = await send({ model: "native/gpt-x", tools: [] }, "other-client/1.0");
        assert.equal(other.tool_choice, "auto", "other clients are left alone");
      } finally {
        await close(host);
        await stopGateway(gateway);
      }
    }
  } finally {
    await close(upstream);
    rmSync(root, { recursive: true, force: true });
  }
});

async function readJson(request) { let text = ""; for await (const chunk of request) text += chunk; return JSON.parse(text || "{}"); }
async function listen(server) { await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); }); return `http://127.0.0.1:${server.address().port}`; }
async function close(server) { if (server?.listening) await new Promise(resolve => server.close(resolve)); }
async function until(predicate, timeout = 10000) { const deadline = Date.now() + timeout; do { if (await predicate()) return; await new Promise(resolve => setTimeout(resolve, 25)); } while (Date.now() < deadline); assert.fail("Timed out waiting for gateway/logs."); }
async function startGateway(root, config) {
  const reserve = createServer(); const url = await listen(reserve); const port = reserve.address().port; await close(reserve);
  const file = path.join(root, "gateway.json");
  writeFileSync(file, JSON.stringify({ host: "127.0.0.1", port, auth: { enabled: false }, rawTrace: { enabled: false }, billing: { enabled: false }, logging: { level: "error", accessLog: false }, ...config }));
  const child = spawn(process.execPath, [entry], { env: { ...process.env, GATEWAY_CONFIG_PATH: file }, stdio: ["ignore", "pipe", "pipe"] });
  let output = ""; child.stdout.on("data", chunk => output += chunk); child.stderr.on("data", chunk => output += chunk);
  try { await until(async () => { if (child.exitCode !== null) throw new Error(output); try { return (await fetch(url + "/health")).ok; } catch { return false; } }); return { child, url }; }
  catch (error) { child.kill(); throw new Error(`${error}\n${output}`); }
}
async function stopGateway({ child }) { if (child.exitCode !== null) return; child.kill(); await new Promise(resolve => { const timer = setTimeout(() => { child.kill("SIGKILL"); resolve(); }, 2000); child.once("exit", () => { clearTimeout(timer); resolve(); }); }); }
