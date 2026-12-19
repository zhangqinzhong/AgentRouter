export type ClipboardTextWriter = {
  writeText(text: string): Promise<void> | void;
};

// Since Electron 44 the main-process `clipboard.writeText()` returns a Promise
// (W3C Clipboard API alignment). Menu click handlers drop the return value, so
// a rejected write would surface as an unhandled rejection; contain it here.
export function writeClipboardText(
  clipboard: ClipboardTextWriter,
  text: string,
  warn: (message: string) => void = console.warn
): Promise<boolean> {
  return Promise.resolve()
    .then(() => clipboard.writeText(text))
    .then(
      () => true,
      (error: unknown) => {
        warn(`[clipboard] Failed to write text: ${error instanceof Error ? error.message : String(error)}`);
        return false;
      }
    );
}
