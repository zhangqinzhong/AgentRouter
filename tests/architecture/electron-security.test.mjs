import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import semver from "semver";

const workspaceManifests = ["package.json", "packages/core/package.json", "packages/electron/package.json", "packages/cli/package.json"];

test("the desktop runtime is on a supported Electron 45 line with its Chromium security backports", () => {
  const manifest = JSON.parse(readFileSync("package.json", "utf8"));
  const npm = JSON.parse(readFileSync("package-lock.json", "utf8"));
  const range = manifest.devDependencies.electron;
  assert.ok(semver.gte(semver.minVersion(range), "45.8.2"), `${range} must not admit Electron releases before 45.8.2`);
  assert.ok(semver.gte(npm.packages["node_modules/electron"].version, "45.8.2"));
});

test("better-sqlite3 is the Node-API 13 line everywhere so one prebuild serves Node and every Electron ABI", () => {
  const npm = JSON.parse(readFileSync("package-lock.json", "utf8"));
  for (const manifestPath of workspaceManifests) {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const range = manifest.dependencies?.["better-sqlite3"];
    assert.ok(range, `${manifestPath} lists better-sqlite3`);
    assert.ok(semver.gte(semver.minVersion(range), "13.2.0"), `${manifestPath} better-sqlite3 ${range} must be >=13.2.0`);
  }
  const locked = npm.packages["node_modules/better-sqlite3"];
  assert.ok(semver.gte(locked.version, "13.2.0"));
  assert.equal(npm.packages["node_modules/prebuild-install"], undefined, "the raw-V8 prebuild-install path is gone");
});

test("the rebuild toolchain knows the installed Electron ABI", () => {
  const npm = JSON.parse(readFileSync("package-lock.json", "utf8"));
  const electronVersion = npm.packages["node_modules/electron"].version;
  const rebuildRequire = createRequire(path.resolve("node_modules/@electron/rebuild/package.json"));
  const nodeAbi = rebuildRequire("node-abi");
  // node-abi throws "Could not detect abi" for Electron lines newer than its registry.
  const abi = nodeAbi.getAbi(electronVersion, "electron");
  if (semver.major(electronVersion) === 45) assert.equal(abi, "150");
  assert.ok(semver.gte(npm.packages["node_modules/electron-builder"].version, "26.18.1"));
});

test("#1957 the npm Electron lock satisfies the patched desktop runtime floor", () => {
  const manifest = JSON.parse(readFileSync("package.json", "utf8"));
  const npm = JSON.parse(readFileSync("package-lock.json", "utf8"));
  const range = manifest.devDependencies.electron;
  assert.ok(semver.gte(semver.minVersion(range), "42.11.18"));
  const npmVersion = npm.packages["node_modules/electron"].version;
  assert.ok(semver.satisfies(npmVersion, range));
  assert.equal(npm.packages[""].devDependencies.electron, range);
});
