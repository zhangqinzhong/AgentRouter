import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import electron from "electron";
import verifyPackagedApp from "../../build/verify-packaged-app.cjs";

const { cleanupBetterSqlitePackage, packagedBetterSqliteBinaries, verifyBetterSqliteNativeModules } = verifyPackagedApp.betterSqliteInternals;
const installedPackageDir = path.resolve("node_modules", "better-sqlite3");
const releaseTargets = [["darwin", "arm64"], ["darwin", "x64"], ["win32", "x64"], ["linux", "x64"]];
const openMemoryDatabase = [
  "const Database = require(process.argv[1]);",
  "const db = new Database(':memory:');",
  "const row = db.prepare('select 1 as ok').all()[0];",
  "db.close();",
  "process.stdout.write(JSON.stringify({ ok: row.ok, modules: process.versions.modules, electron: process.versions.electron || null }));"
].join(" ");

test("better-sqlite3 ships Node-API prebuilds for every release target", () => {
  const manifest = JSON.parse(readFileSync(path.join(installedPackageDir, "package.json"), "utf8"));
  assert.equal(manifest.gypfile, false);
  for (const [platform, arch] of releaseTargets) {
    assert.ok(existsSync(path.join(installedPackageDir, "prebuilds", `${platform}-${arch}.node`)), `${platform}-${arch} prebuild`);
  }
});

test("the same better-sqlite3 binary opens a database under Node.js and under Electron as Node", () => {
  const nodeEnv = { ...process.env };
  delete nodeEnv.ELECTRON_RUN_AS_NODE;
  const runtimes = [
    { command: process.execPath, env: nodeEnv },
    { command: electron, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } }
  ];
  for (const runtime of runtimes) {
    const result = spawnSync(runtime.command, ["-e", openMemoryDatabase, installedPackageDir], {
      encoding: "utf8",
      env: runtime.env,
      timeout: 60_000
    });
    assert.equal(result.status, 0, `${runtime.command} failed: ${result.stderr}`);
    const probe = JSON.parse(result.stdout);
    assert.equal(probe.ok, 1);
    if (runtime.command === electron) {
      assert.ok(probe.electron, "probe ran inside Electron");
    }
  }
});

test("packaging keeps only the target better-sqlite3 prebuilds and verifies the binary the loader will pick", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "ar-better-sqlite-packaging-"));
  try {
    for (const [platform, arch] of releaseTargets) {
      const resourcesDir = path.join(root, `${platform}-${arch}`);
      const packageDir = stagePackagedBetterSqlite(resourcesDir);
      cleanupBetterSqlitePackage(resourcesDir, platform, arch);
      const kept = readdirSync(path.join(packageDir, "prebuilds")).sort();
      assert.deepEqual(
        kept,
        platform === "linux" ? [`linux-${arch}.node`, `linuxmusl-${arch}.node`] : [`${platform}-${arch}.node`]
      );
      assert.equal(existsSync(path.join(packageDir, "deps")), false);
      assert.equal(existsSync(path.join(packageDir, "binding.gyp")), false);
      assert.deepEqual(
        packagedBetterSqliteBinaries(packageDir, platform, arch).map((entry) => path.relative(packageDir, entry.file)),
        [path.join("prebuilds", `${platform}-${arch}.node`)]
      );
      verifyBetterSqliteNativeModules(resourcesDir, platform, arch);
    }

    const universal = path.join(root, "darwin-universal");
    const universalPackage = stagePackagedBetterSqlite(universal);
    cleanupBetterSqlitePackage(universal, "darwin", "universal");
    assert.deepEqual(readdirSync(path.join(universalPackage, "prebuilds")).sort(), ["darwin-arm64.node", "darwin-x64.node"]);
    verifyBetterSqliteNativeModules(universal, "darwin", "universal");
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});

test("packaging rejects a missing or wrong-platform better-sqlite3 binary", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "ar-better-sqlite-packaging-"));
  try {
    const missing = path.join(root, "missing");
    const missingPackage = stagePackagedBetterSqlite(missing);
    rmSync(path.join(missingPackage, "prebuilds", "win32-x64.node"));
    assert.throws(() => verifyBetterSqliteNativeModules(missing, "win32", "x64"), /better-sqlite3 native module is missing/);

    // A deliberate source build wins in better-sqlite3's loader, so it is the
    // binary that must match the target.
    const staleSourceBuild = path.join(root, "stale-source-build");
    const stalePackage = stagePackagedBetterSqlite(staleSourceBuild);
    mkdirSync(path.join(stalePackage, "build", "Release"), { recursive: true });
    copyFileSync(
      path.join(installedPackageDir, "prebuilds", "linux-x64.node"),
      path.join(stalePackage, "build", "Release", "better_sqlite3.node")
    );
    assert.deepEqual(
      packagedBetterSqliteBinaries(stalePackage, "darwin", "arm64").map((entry) => path.relative(stalePackage, entry.file)),
      [path.join("build", "Release", "better_sqlite3.node")]
    );
    assert.throws(() => verifyBetterSqliteNativeModules(staleSourceBuild, "darwin", "arm64"), /targets linux\/x64/);
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});

function stagePackagedBetterSqlite(resourcesDir) {
  const packageDir = path.join(resourcesDir, "app.asar.unpacked", "node_modules", "better-sqlite3");
  mkdirSync(path.join(packageDir, "prebuilds"), { recursive: true });
  mkdirSync(path.join(packageDir, "deps"), { recursive: true });
  writeFileSync(path.join(packageDir, "binding.gyp"), "{}");
  for (const entry of readdirSync(path.join(installedPackageDir, "prebuilds"))) {
    copyFileSync(path.join(installedPackageDir, "prebuilds", entry), path.join(packageDir, "prebuilds", entry));
  }
  return packageDir;
}
