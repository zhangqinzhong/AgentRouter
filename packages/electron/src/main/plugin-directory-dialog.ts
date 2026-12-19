import { statSync } from "node:fs";
import path from "node:path";
import type { OpenDialogOptions } from "electron";

export type PluginDirectoryPicker = {
  options(): OpenDialogOptions;
  remember(filePaths: readonly string[]): void;
};

// Since Electron 43, open/save dialogs without `defaultPath` always start in
// Downloads and the OS no longer restores the last-used folder. Remember the
// parent of the last chosen plugin directory for the rest of the session so the
// picker reopens next to the user's plugins (Electron's documented migration).
export function createPluginDirectoryPicker(
  isDirectory: (candidate: string) => boolean = existingDirectory
): PluginDirectoryPicker {
  let lastParentDirectory: string | undefined;
  return {
    options(): OpenDialogOptions {
      const options: OpenDialogOptions = {
        buttonLabel: "Select plugin",
        properties: ["openDirectory"],
        title: "Select plugin directory"
      };
      if (lastParentDirectory && isDirectory(lastParentDirectory)) {
        options.defaultPath = lastParentDirectory;
      }
      return options;
    },
    remember(filePaths: readonly string[]): void {
      const selected = filePaths[0];
      if (selected) {
        lastParentDirectory = path.dirname(selected);
      }
    }
  };
}

function existingDirectory(candidate: string): boolean {
  try {
    return statSync(candidate).isDirectory();
  } catch {
    return false;
  }
}
