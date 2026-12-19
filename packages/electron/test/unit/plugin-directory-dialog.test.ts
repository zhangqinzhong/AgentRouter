import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createPluginDirectoryPicker } from "@agentrouter/electron/main/plugin-directory-dialog.ts";

test("plugin directory picker leaves defaultPath unset until a directory was chosen", () => {
  const picker = createPluginDirectoryPicker(() => true);
  const options = picker.options();
  assert.deepEqual(options, {
    buttonLabel: "Select plugin",
    properties: ["openDirectory"],
    title: "Select plugin directory"
  });
  assert.equal(Object.hasOwn(options, "defaultPath"), false);
});

test("plugin directory picker reopens next to the last chosen plugin (Electron 43 defaults to Downloads)", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "ar-plugin-picker-"));
  try {
    const pluginsDir = path.join(root, "plugins");
    const plugin = path.join(pluginsDir, "my-plugin");
    mkdirSync(plugin, { recursive: true });
    const picker = createPluginDirectoryPicker();
    picker.remember([plugin]);
    assert.equal(picker.options().defaultPath, pluginsDir);

    picker.remember([]);
    assert.equal(picker.options().defaultPath, pluginsDir);

    rmSync(pluginsDir, { force: true, recursive: true });
    assert.equal(Object.hasOwn(picker.options(), "defaultPath"), false);
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});
