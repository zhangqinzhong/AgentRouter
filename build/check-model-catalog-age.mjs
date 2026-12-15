// Release gate: the bundled model catalog (packages/core/models.json) supplies every
// model's context window, pricing and reasoning presets, and the app does not refresh it.
// A release must not ship a catalog that predates the models users are adding.
// Refresh it with `npm run models:update` and commit the result.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const maxAgeDays = Number(process.env.AR_MODEL_CATALOG_MAX_AGE_DAYS || 30);
const catalogUrl = new URL("../packages/core/models.json", import.meta.url);
const generatedAt = Date.parse(JSON.parse(readFileSync(catalogUrl, "utf8")).generatedAt ?? "");
if (!Number.isFinite(generatedAt)) {
  throw new Error("packages/core/models.json has no valid generatedAt. Run npm run models:update.");
}

// Measured against the released commit, so re-running the check later gives the same answer.
const commitTime = Date.parse(execFileSync("git", ["log", "-1", "--format=%cI", "HEAD"], { encoding: "utf8" }).trim());
const ageDays = (commitTime - generatedAt) / 86_400_000;
if (ageDays > maxAgeDays) {
  throw new Error(
    `The model catalog was generated ${Math.floor(ageDays)} days before this commit (limit ${maxAgeDays}). ` +
    "Run npm run models:update, review the diff and commit packages/core/models.json."
  );
}
console.log(`Model catalog generated ${new Date(generatedAt).toISOString()}, ${Math.max(0, Math.floor(ageDays))} days before HEAD.`);
