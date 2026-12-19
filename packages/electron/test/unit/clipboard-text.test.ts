import assert from "node:assert/strict";
import test from "node:test";
import { writeClipboardText } from "@agentrouter/electron/main/clipboard-text.ts";

test("clipboard text writes await the Electron 44+ promise-returning writeText", async () => {
  const written: string[] = [];
  const warnings: string[] = [];
  const ok = await writeClipboardText(
    {
      writeText: async (text: string) => {
        await new Promise((resolve) => setTimeout(resolve, 1));
        written.push(text);
      }
    },
    "https://example.com/page",
    (message) => warnings.push(message)
  );
  assert.equal(ok, true);
  assert.deepEqual(written, ["https://example.com/page"]);
  assert.deepEqual(warnings, []);
});

test("clipboard text write failures are contained instead of becoming unhandled rejections", async () => {
  const warnings: string[] = [];
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => unhandled.push(reason);
  process.on("unhandledRejection", onUnhandled);
  try {
    const rejected = await writeClipboardText(
      { writeText: () => Promise.reject(new Error("clipboard unavailable")) },
      "https://example.com",
      (message) => warnings.push(message)
    );
    const thrown = await writeClipboardText(
      {
        writeText: () => {
          throw new Error("sync failure");
        }
      },
      "https://example.com",
      (message) => warnings.push(message)
    );
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(rejected, false);
    assert.equal(thrown, false);
    assert.deepEqual(warnings, [
      "[clipboard] Failed to write text: clipboard unavailable",
      "[clipboard] Failed to write text: sync failure"
    ]);
    assert.deepEqual(unhandled, []);
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
});

test("clipboard text writes still accept a synchronous writer", async () => {
  const written: string[] = [];
  assert.equal(await writeClipboardText({ writeText: (text: string) => void written.push(text) }, "plain"), true);
  assert.deepEqual(written, ["plain"]);
});
