import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createBetterSqliteDatabase } from "@agentrouter/core/storage/sqlite-native.ts";

test("SQLite databases open through better-sqlite3's own Node-API loader", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "ar-sqlite-native-"));
  const file = path.join(root, "store.sqlite");
  try {
    const writer = createBetterSqliteDatabase(file);
    writer.exec("create table entries (id integer primary key, value text)");
    writer.prepare("insert into entries (value) values (?)").run("kept");
    writer.close();

    const reader = createBetterSqliteDatabase(file, { fileMustExist: true, readonly: true, timeout: 1000 });
    assert.deepEqual(reader.prepare("select value from entries").all(), [{ value: "kept" }]);
    assert.throws(() => reader.prepare("insert into entries (value) values ('x')").run(), /readonly/i);
    reader.close();

    assert.throws(() => createBetterSqliteDatabase(path.join(root, "missing.sqlite"), { fileMustExist: true }));
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});
