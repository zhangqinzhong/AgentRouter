import DatabaseConstructor, { type Database as BetterSqliteDatabase } from "better-sqlite3";

export type {
  Database as BetterSqliteDatabase,
  Statement as BetterSqliteStatement
} from "better-sqlite3";

export type BetterSqliteDatabaseOptions = {
  fileMustExist?: boolean;
  readonly?: boolean;
  timeout?: number;
};

// better-sqlite3 13 is a Node-API addon. Its own loader picks a deliberate
// source build (build/Release) first and otherwise the packaged
// prebuilds/<platform>-<arch>.node, which load unchanged under Node.js and every
// Electron ABI. The package `exports` map no longer exposes build/ paths, so
// the binding is not resolved here.
export function createBetterSqliteDatabase(
  filename: string,
  options: BetterSqliteDatabaseOptions = {}
): BetterSqliteDatabase {
  return new DatabaseConstructor(filename, options);
}
