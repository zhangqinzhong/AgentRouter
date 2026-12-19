import assert from "node:assert/strict";
import test from "node:test";
import { isLaunchAtLoginSupported, launchAtLoginSettings } from "@agentrouter/electron/main/launch-at-login.ts";

test("launch at login is available only on supported desktop platforms", () => {
  assert.equal(isLaunchAtLoginSupported("darwin"), true);
  assert.equal(isLaunchAtLoginSupported("win32"), true);
  assert.equal(isLaunchAtLoginSupported("linux"), false);
});

test("macOS login item settings only carry openAtLogin (Electron 44 removed openAsHidden)", () => {
  for (const openAtLogin of [true, false]) {
    const settings = launchAtLoginSettings(openAtLogin, {
      appPath: "/Applications/AgentRouter.app/Contents/Resources/app.asar",
      defaultApp: false,
      execPath: "/Applications/AgentRouter.app/Contents/MacOS/AgentRouter",
      platform: "darwin"
    });
    assert.deepEqual(settings, { openAtLogin });
    assert.equal(Object.hasOwn(settings, "openAsHidden"), false);
  }
});

test("Windows login item settings keep the executable path and the dev app argument", () => {
  assert.deepEqual(
    launchAtLoginSettings(true, {
      appPath: "C:\\src\\AgentRouter\\packages\\electron",
      defaultApp: true,
      execPath: "C:\\Program Files\\Electron\\electron.exe",
      platform: "win32"
    }),
    {
      args: ["C:\\src\\AgentRouter\\packages\\electron"],
      openAtLogin: true,
      path: "C:\\Program Files\\Electron\\electron.exe"
    }
  );
  assert.deepEqual(
    launchAtLoginSettings(false, {
      appPath: "",
      defaultApp: false,
      execPath: "C:\\Users\\me\\AppData\\Local\\Programs\\AgentRouter\\AgentRouter.exe",
      platform: "win32"
    }),
    {
      args: [],
      openAtLogin: false,
      path: "C:\\Users\\me\\AppData\\Local\\Programs\\AgentRouter\\AgentRouter.exe"
    }
  );
});
