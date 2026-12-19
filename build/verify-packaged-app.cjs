const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

// better-sqlite3 13+ is a Node-API addon. Its lib/binding.js loads a deliberate
// source build from build/Release first and otherwise
// prebuilds/<platform|linuxmusl>-<arch>.node, which the npm package ships for
// every supported target. Only the .node files are unpacked from app.asar.
const betterSqlitePackageRelativePath = path.join(
  "app.asar.unpacked",
  "node_modules",
  "better-sqlite3",
);
const betterSqliteSourceBuildRelativePath = path.join(
  "build",
  "Release",
  "better_sqlite3.node",
);
const betterSqlitePrebuildsDirName = "prebuilds";
const betterSqlitePrunablePaths = [
  "deps",
  "src",
  "binding.gyp",
  "README.md",
  "docs",
  "benchmark",
  "benchmarks",
  "test",
  path.join("build", "Release", "obj"),
  path.join("build", "Release", "obj.target"),
];

module.exports = async function verifyPackagedApp(context) {
  const platform = context?.electronPlatformName;
  const arch = normalizeArch(context?.arch);
  const appOutDir = context?.appOutDir;

  if (!platform || !appOutDir) {
    throw new Error(
      "Packaged app verification did not receive electron-builder platform context.",
    );
  }

  const resourcesDir = findResourcesDir(appOutDir, platform);
  assertFile(path.join(resourcesDir, "app.asar"), "Packaged app archive");
  cleanupBetterSqlitePackage(resourcesDir, platform, arch);
  if (platform === "darwin") {
    const assetsCar = path.join(resourcesDir, "Assets.car");
    if (fs.existsSync(assetsCar)) {
      assertFile(assetsCar, "Native Icon Composer asset catalog");
    } else {
      console.warn(
        "Assets.car is missing; continuing with the icns icon fallback.",
      );
    }
    assertFile(
      path.join(resourcesDir, "AgentRouter.icns"),
      "Native app icon fallback",
    );
    assertFile(
      path.join(resourcesDir, "native", "AgentRouterTray"),
      "Native menu bar executable",
    );
    const launcher = path.join(
      resourcesDir,
      "app-launcher",
      "AgentRouterAppLauncher",
    );
    assertFile(launcher, "LaunchServices application launcher");
    if (arch && !nativeArchMatches(inspectNativeModule(launcher), arch)) {
      throw new Error(
        "Application launcher architecture does not match the app",
      );
    }
    const widget = path.join(
      resourcesDir,
      "..",
      "PlugIns",
      "AgentRouterWidget.appex",
    );
    const widgetInfo = path.join(widget, "Contents", "Info.plist");
    assertFile(widgetInfo, "WidgetKit extension metadata");
    const binary = path.join(widget, "Contents", "MacOS", "AgentRouterWidget");
    assertFile(binary, "WidgetKit extension executable");
    if (arch && !nativeArchMatches(inspectNativeModule(binary), arch)) {
      throw new Error(
        "WidgetKit extension architecture does not match the app",
      );
    }
  }

  const sessionDir = path.join(
    resourcesDir,
    "app.asar.unpacked",
    "dist",
    "main",
  );
  const sessionManifest = JSON.parse(
    fs.readFileSync(path.join(sessionDir, "session-runtime.json"), "utf8"),
  );
  if (
    sessionManifest.platform !== platform ||
    (arch && sessionManifest.arch !== arch)
  )
    throw new Error("Session runtime target mismatch");
  for (const stem of [
    "agentrouter-session-reader",
    "agentrouter-session-cli",
    "agentrouter-session-mcp",
  ]) {
    const name = stem + (platform === "win32" ? ".exe" : "");
    const file = path.join(sessionDir, name);
    assertFile(file, "Session runtime");
    if (
      crypto
        .createHash("sha256")
        .update(fs.readFileSync(file))
        .digest("hex") !== sessionManifest.binaries[name]
    )
      throw new Error("Session runtime checksum mismatch");
    if (arch && !nativeArchMatches(inspectNativeModule(file), arch))
      throw new Error("Session runtime architecture mismatch");
  }
  assertFile(
    path.join(sessionDir, "session-core-LICENSE"),
    "Session core license",
  );
  assertFile(
    path.join(sessionDir, "session-plugin", ".codex-plugin", "plugin.json"),
    "Session plugin",
  );
  const memoryDir = path.join(resourcesDir, "ai-memory");
  const memoryManifest = JSON.parse(
    fs.readFileSync(path.join(memoryDir, "manifest.json"), "utf8"),
  );
  const memoryBinary = path.join(
    memoryDir,
    platform === "win32" ? "ai-memory.exe" : "ai-memory",
  );
  assertFile(memoryBinary, "Memory runtime");
  const memoryDigest = crypto
    .createHash("sha256")
    .update(fs.readFileSync(memoryBinary))
    .digest("hex");
  if (
    memoryManifest.platform !== platform ||
    (arch && memoryManifest.arch !== arch) ||
    memoryDigest !== memoryManifest.binarySha256
  ) {
    throw new Error("Packaged memory runtime platform or checksum mismatch");
  }
  verifyBetterSqliteNativeModules(resourcesDir, platform, arch);
};

module.exports.betterSqliteInternals = {
  cleanupBetterSqlitePackage,
  packagedBetterSqliteBinaries,
  verifyBetterSqliteNativeModules,
};

function verifyBetterSqliteNativeModules(resourcesDir, platform, arch) {
  const packageDir = path.join(resourcesDir, betterSqlitePackageRelativePath);
  for (const { file, arch: expectedArch } of packagedBetterSqliteBinaries(
    packageDir,
    platform,
    arch,
  )) {
    assertFile(file, "better-sqlite3 native module");
    const nativeInfo = inspectNativeModule(file);
    if (
      nativeInfo.platform !== platform ||
      (expectedArch && !nativeArchMatches(nativeInfo, expectedArch))
    ) {
      throw new Error(
        `Packaged better-sqlite3 native module ${path.relative(packageDir, file)} targets ${formatNativeInfo(nativeInfo)}, ` +
          `but electron-builder is packaging ${platform}/${expectedArch ?? arch}. ` +
          "Reinstall dependencies with npm ci so better-sqlite3 ships its Node-API prebuilds, and remove any stale build/Release output before packaging.",
      );
    }
  }
}

// Returns the binaries better-sqlite3's loader will pick in the packaged app:
// a source build wins for every arch, otherwise one prebuild per target arch.
function packagedBetterSqliteBinaries(packageDir, platform, arch) {
  const sourceBuild = path.join(packageDir, betterSqliteSourceBuildRelativePath);
  if (fs.existsSync(sourceBuild)) {
    return [{ arch, file: sourceBuild }];
  }
  const archs = betterSqliteTargetArchs(arch);
  if (!archs) {
    throw new Error(
      `Cannot verify better-sqlite3 prebuilds without a target architecture for ${platform}.`,
    );
  }
  return archs.map((targetArch) => ({
    arch: targetArch,
    file: path.join(
      packageDir,
      betterSqlitePrebuildsDirName,
      `${platform}-${targetArch}.node`,
    ),
  }));
}

function cleanupBetterSqlitePackage(resourcesDir, platform, arch) {
  const packageDir = path.join(resourcesDir, betterSqlitePackageRelativePath);
  for (const relativePath of betterSqlitePrunablePaths) {
    fs.rmSync(path.join(packageDir, relativePath), {
      force: true,
      recursive: true,
    });
  }
  const prebuildsDir = path.join(packageDir, betterSqlitePrebuildsDirName);
  if (!fs.existsSync(prebuildsDir)) {
    return;
  }
  for (const entry of fs.readdirSync(prebuildsDir)) {
    if (!isTargetBetterSqlitePrebuild(entry, platform, arch)) {
      fs.rmSync(path.join(prebuildsDir, entry), {
        force: true,
        recursive: true,
      });
    }
  }
}

function isTargetBetterSqlitePrebuild(fileName, platform, arch) {
  const match = /^([a-z0-9]+)-([a-z0-9]+)\.node$/.exec(fileName);
  if (!match) {
    return false;
  }
  const [, prebuildPlatform, prebuildArch] = match;
  // The loader picks linuxmusl-<arch> when the process maps musl's loader, so
  // keep both Linux libc variants for the target arch.
  const platforms = platform === "linux" ? ["linux", "linuxmusl"] : [platform];
  const archs = betterSqliteTargetArchs(arch);
  return (
    platforms.includes(prebuildPlatform) &&
    (!archs || archs.includes(prebuildArch))
  );
}

function betterSqliteTargetArchs(arch) {
  if (!arch) {
    return undefined;
  }
  return arch === "universal" ? ["x64", "arm64"] : [arch];
}

function findResourcesDir(appOutDir, platform) {
  if (platform !== "darwin") {
    return path.join(appOutDir, "resources");
  }

  const appBundle = fs
    .readdirSync(appOutDir)
    .find(
      (entry) =>
        entry.endsWith(".app") &&
        fs.statSync(path.join(appOutDir, entry)).isDirectory(),
    );
  if (!appBundle) {
    throw new Error(`Could not find a .app bundle in ${appOutDir}`);
  }
  return path.join(appOutDir, appBundle, "Contents", "Resources");
}

function assertFile(file, label) {
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    throw new Error(`${label} is missing: ${file}`);
  }

  if (!stat.isFile() || stat.size === 0) {
    throw new Error(`${label} is empty or not a file: ${file}`);
  }
}

function inspectNativeModule(file) {
  const buffer = fs.readFileSync(file);
  if (buffer.length < 32) {
    throw new Error(`Native module is too small to identify: ${file}`);
  }

  if (buffer[0] === 0x4d && buffer[1] === 0x5a) {
    return inspectPe(buffer, file);
  }
  if (
    buffer[0] === 0x7f &&
    buffer[1] === 0x45 &&
    buffer[2] === 0x4c &&
    buffer[3] === 0x46
  ) {
    return inspectElf(buffer);
  }

  const magicLe = buffer.readUInt32LE(0);
  const magicBe = buffer.readUInt32BE(0);
  if (
    magicLe === 0xfeedface ||
    magicLe === 0xfeedfacf ||
    magicLe === 0xcefaedfe ||
    magicLe === 0xcffaedfe
  ) {
    return inspectMachO(buffer, magicLe);
  }
  if (magicBe === 0xcafebabe || magicBe === 0xcafebabf) {
    return inspectFatMachO(buffer, magicBe);
  }

  throw new Error(`Native module has an unknown binary format: ${file}`);
}

function inspectPe(buffer, file) {
  const peOffset = buffer.readUInt32LE(0x3c);
  if (
    peOffset + 6 >= buffer.length ||
    buffer.toString("ascii", peOffset, peOffset + 4) !== "PE\0\0"
  ) {
    throw new Error(`Native module has an invalid PE header: ${file}`);
  }
  const machine = buffer.readUInt16LE(peOffset + 4);
  return {
    arch: peMachineArch(machine),
    platform: "win32",
  };
}

function inspectElf(buffer) {
  const machine = buffer.readUInt16LE(18);
  return {
    arch: elfMachineArch(machine),
    platform: "linux",
  };
}

function inspectMachO(buffer, magicLe) {
  const bigEndian = magicLe === 0xcefaedfe || magicLe === 0xcffaedfe;
  const cpuType = bigEndian ? buffer.readUInt32BE(4) : buffer.readUInt32LE(4);
  return {
    arch: machCpuArch(cpuType),
    platform: "darwin",
  };
}

function inspectFatMachO(buffer, magicBe) {
  const archs = [];
  const count = buffer.readUInt32BE(4);
  const entrySize = magicBe === 0xcafebabf ? 32 : 20;
  for (let index = 0; index < count; index += 1) {
    const offset = 8 + index * entrySize;
    if (offset + 8 > buffer.length) {
      break;
    }
    archs.push(machCpuArch(buffer.readUInt32BE(offset)));
  }
  return {
    arch: "universal",
    archs,
    platform: "darwin",
  };
}

function peMachineArch(machine) {
  if (machine === 0x8664) {
    return "x64";
  }
  if (machine === 0xaa64) {
    return "arm64";
  }
  if (machine === 0x014c) {
    return "ia32";
  }
  return `unknown-pe-${machine.toString(16)}`;
}

function elfMachineArch(machine) {
  if (machine === 0x3e) {
    return "x64";
  }
  if (machine === 0xb7) {
    return "arm64";
  }
  if (machine === 0x03) {
    return "ia32";
  }
  if (machine === 0x28) {
    return "armv7l";
  }
  return `unknown-elf-${machine.toString(16)}`;
}

function machCpuArch(cpuType) {
  if (cpuType === 0x01000007) {
    return "x64";
  }
  if (cpuType === 0x0100000c) {
    return "arm64";
  }
  if (cpuType === 0x00000007) {
    return "ia32";
  }
  return `unknown-macho-${cpuType.toString(16)}`;
}

function normalizeArch(arch) {
  if (typeof arch === "string") {
    return arch;
  }
  const electronBuilderArchNames = new Map([
    [0, "ia32"],
    [1, "x64"],
    [2, "armv7l"],
    [3, "arm64"],
    [4, "universal"],
  ]);
  return electronBuilderArchNames.get(arch);
}

function nativeArchMatches(info, arch) {
  if (info.arch === arch) {
    return true;
  }
  if (info.arch === "universal") {
    return arch === "universal" || Boolean(info.archs?.includes(arch));
  }
  return false;
}

function formatNativeInfo(info) {
  return info.arch === "universal" && info.archs?.length
    ? `${info.platform}/${info.arch} (${info.archs.join(", ")})`
    : `${info.platform}/${info.arch}`;
}
