import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { validateSandboxedPreloadBundles } from "../../build/sandboxed-preload-guard.mjs";

function metafile(imports) {
  return {
    outputs: {
      "packages/electron/dist/main/preload.js": { imports },
      "packages/electron/dist/main/main.js": { imports: [{ external: true, path: "node:fs" }] }
    }
  };
}

test("Electron 45 preload guard accepts bundles that only require electron", () => {
  assert.doesNotThrow(() =>
    validateSandboxedPreloadBundles(metafile([{ external: true, path: "electron" }]), {
      readOutput: (outputPath) =>
        outputPath.endsWith("main.js") ? "setImmediate(() => Buffer.from('main is not sandboxed'))" : 'const e=require("electron");e.ipcRenderer.on("x",()=>{});t.Buffer;const s="Buffer";'
    })
  );
});

test("Electron 45 preload guard rejects Node shims and removed sandboxed globals", () => {
  assert.throws(
    () => validateSandboxedPreloadBundles(metafile([{ external: true, path: "events" }]), { readOutput: () => 'require("events")' }),
    /require\("events"\) is not available in sandboxed preloads/
  );
  for (const [source, global] of [
    ["const b = Buffer.from('x');", "Buffer"],
    ["setImmediate(run);", "setImmediate"],
    ["x&&clearImmediate(t)", "clearImmediate"]
  ]) {
    assert.throws(
      () => validateSandboxedPreloadBundles(metafile([{ external: true, path: "electron" }]), { readOutput: () => source }),
      new RegExp(`${global} is not a global in sandboxed preloads`)
    );
  }
});

test("every Electron window and view that sets webPreferences runs sandboxed", () => {
  const sourceDir = path.join("packages", "electron", "src", "main");
  const offenders = [];
  for (const entry of readdirSync(sourceDir, { recursive: true })) {
    const file = path.join(sourceDir, String(entry));
    if (!/\.tsx?$/.test(file)) continue;
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(/webPreferences:\s*\{/g)) {
      const block = source.slice(match.index, source.indexOf("}", match.index));
      if (!/sandbox:\s*true/.test(block)) {
        offenders.push(`${file}:${source.slice(0, match.index).split("\n").length}`);
      }
    }
  }
  assert.deepEqual(offenders, []);
});
