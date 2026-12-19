import { app } from "electron";
import type { AppConfig } from "@agentrouter/core/contracts/app";

export function isLaunchAtLoginSupported(platform = process.platform): boolean {
  return platform === "darwin" || platform === "win32";
}

export function syncLaunchAtLogin(config: Pick<AppConfig, "launchAtLogin">): void {
  if (!isLaunchAtLoginSupported()) {
    return;
  }
  const openAtLogin = Boolean(config.launchAtLogin);
  const current = app.getLoginItemSettings();
  if (current.openAtLogin === openAtLogin) {
    return;
  }
  app.setLoginItemSettings(loginItemSettings(openAtLogin));
}

export type LaunchAtLoginSettingsContext = {
  appPath: string;
  defaultApp: boolean;
  execPath: string;
  platform: NodeJS.Platform;
};

// Electron 44 removed the pre-macOS 13 `openAsHidden` login item attribute, so
// macOS only takes `openAtLogin`. Windows still needs the executable path and,
// for an unpackaged dev run, the app path argument.
export function launchAtLoginSettings(openAtLogin: boolean, context: LaunchAtLoginSettingsContext): Electron.Settings {
  if (context.platform === "darwin") {
    return { openAtLogin };
  }
  return {
    args: context.defaultApp ? [context.appPath] : [],
    openAtLogin,
    path: context.execPath
  };
}

function loginItemSettings(openAtLogin: boolean): Electron.Settings {
  const defaultApp = Boolean(process.defaultApp);
  return launchAtLoginSettings(openAtLogin, {
    appPath: defaultApp ? app.getAppPath() : "",
    defaultApp,
    execPath: process.execPath,
    platform: process.platform
  });
}
