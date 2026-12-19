import { readFileSync } from "node:fs";
import path from "node:path";

// Electron 45 sandboxed preloads can only require electron (and its
// electron/renderer, electron/common entries) and no longer get the Buffer,
// setImmediate and clearImmediate globals or the events/timers/url shims.
// Every AR window and view that loads these preloads is sandboxed.
export const sandboxedPreloadBundleNames = ["preload.js", "browser-preload.js"];
const sandboxedPreloadAllowedRequires = new Set(["electron", "electron/renderer", "electron/common"]);
const sandboxedPreloadRemovedGlobals = /(?<![\w$.'"`])(Buffer|setImmediate|clearImmediate)(?![\w$])/;

export function validateSandboxedPreloadBundles(metafile, { readOutput, workingDir = process.cwd() } = {}) {
  if (!metafile) {
    return;
  }
  const read = readOutput ?? ((outputPath) => readFileSync(path.resolve(workingDir, outputPath), "utf8"));
  for (const [outputPath, output] of Object.entries(metafile.outputs)) {
    const bundleName = path.basename(outputPath);
    if (!sandboxedPreloadBundleNames.includes(bundleName)) {
      continue;
    }
    const violations = [];
    for (const imported of output.imports ?? []) {
      if (imported.external && !sandboxedPreloadAllowedRequires.has(imported.path)) {
        violations.push(`require("${imported.path}") is not available in sandboxed preloads`);
      }
    }
    const removedGlobal = sandboxedPreloadRemovedGlobals.exec(read(outputPath));
    if (removedGlobal) {
      violations.push(`${removedGlobal[1]} is not a global in sandboxed preloads`);
    }
    if (violations.length > 0) {
      throw new Error([
        `Sandboxed preload bundle ${bundleName} uses APIs Electron removed from sandboxed preloads.`,
        ...violations.map((violation) => `- ${violation}`)
      ].join("\n"));
    }
  }
}
