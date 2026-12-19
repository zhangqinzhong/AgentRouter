import { parse as parseToml } from "smol-toml";

// Reverting a Codex takeover must only undo what AgentRouter wrote. Codex and the
// user keep editing config.toml while the takeover is active ([projects.*] trust
// levels, [mcp_servers.*], [notice] flags, ...); writing the pre-takeover
// snapshot over the whole file would silently drop those edits.
export type CodexOwnedConfigShape = {
  // Comment lines AgentRouter adds around its blocks (matched after trimming).
  markerLines: readonly string[];
  // Comment lines AgentRouter adds that start with one of these prefixes.
  markerLinePrefixes: readonly string[];
  // The marker written directly above AgentRouter's [model_providers.<id>] table.
  providerBlockStart: string;
  // Root keys AgentRouter replaces with its own values.
  rootKeys: readonly string[];
  // Provider ids whose [model_providers.<id>] tables AgentRouter writes.
  providerIds: readonly string[];
  // MCP server names whose [mcp_servers.<name>] tables AgentRouter writes.
  mcpServerNames: readonly string[];
  // [profiles.<id>] tables AgentRouter may move out of config.toml; restored
  // from the snapshot only when the current file no longer has them.
  profileIds: readonly string[];
};

type TomlSection = {
  lines: string[];
  path?: string[];
};

type TomlRecord = Record<string, unknown>;

/**
 * Removes AgentRouter-owned keys and tables from `current` and puts back the
 * snapshot's values for exactly those keys. Everything else in `current` is kept
 * as written. Falls back to the whole snapshot when either file cannot be
 * parsed, or when the surgical result does not match the intended outcome.
 */
export function restoreCodexOwnedConfig(current: string, original: string, shape: CodexOwnedConfigShape): string {
  const currentConfig = tryParseToml(current);
  const originalConfig = tryParseToml(original);
  if (!currentConfig || !originalConfig) {
    return original;
  }

  const currentSections = splitTomlSections(current);
  const originalSections = splitTomlSections(original);
  const providerIds = uniqueStrings([...shape.providerIds, ...managedProviderBlockIds(current, shape.providerBlockStart)]);
  const ownedPrefixes = [
    ...providerIds.map((id) => ["model_providers", id]),
    ...shape.mcpServerNames.map((name) => ["mcp_servers", name])
  ];
  const profilePrefixes = shape.profileIds.map((id) => ["profiles", id]);
  const isOwned = (sectionPath: string[] | undefined) =>
    Boolean(sectionPath && ownedPrefixes.some((prefix) => hasPathPrefix(sectionPath, prefix)));
  const missingProfilePrefixes = profilePrefixes.filter((prefix) =>
    !currentSections.some((section) => section.path && hasPathPrefix(section.path, prefix)));

  const [originalRoot] = originalSections;
  const restoredRootLines = originalRoot.lines
    .filter((line) => isRootKeyLine(line, shape.rootKeys))
    .map(ensureLineBreak);
  const [currentRoot, ...currentTables] = currentSections;
  const rootLines = currentRoot.lines.filter((line) => !isMarkerLine(line, shape) && !isRootKeyLine(line, shape.rootKeys));
  const tableChunks = currentTables.map((section) => {
    const lines = section.lines.filter((line) => !isMarkerLine(line, shape));
    // Comments right above the next header belong to that header, not to the
    // AgentRouter table being dropped.
    return (isOwned(section.path) ? trailingCommentLines(lines) : lines).join("");
  });
  const appendedChunks = originalSections
    .filter((section) => section.path &&
      (isOwned(section.path) || missingProfilePrefixes.some((prefix) => hasPathPrefix(section.path!, prefix))))
    .map((section) => `\n${ensureLineBreak(section.lines.join("").trimEnd())}`);
  const restored = normalizeBlankLines([
    restoredRootLines.join(""),
    trimLeadingBlankLines(rootLines.join("")),
    ...tableChunks,
    ...appendedChunks
  ].join(""));

  const restoredConfig = tryParseToml(restored);
  if (!restoredConfig) {
    return original;
  }
  if (canonicalTomlJson(restoredConfig) === canonicalTomlJson(originalConfig)) {
    // Nothing changed outside AgentRouter's keys; keep the snapshot byte-for-byte.
    return original;
  }
  const expected = expectedRestoredConfig(currentConfig, originalConfig, {
    missingProfileIds: missingProfilePrefixes.map((prefix) => prefix[1]),
    mcpServerNames: shape.mcpServerNames,
    providerIds,
    rootKeys: shape.rootKeys
  });
  return canonicalTomlJson(pruneEmptyTables(restoredConfig)) === canonicalTomlJson(pruneEmptyTables(expected))
    ? restored
    : original;
}

export function isEmptyCodexConfig(content: string): boolean {
  const parsed = tryParseToml(content);
  return parsed ? Object.keys(pruneEmptyTables(parsed)).length === 0 : content.trim() === "";
}

function expectedRestoredConfig(
  current: TomlRecord,
  original: TomlRecord,
  owned: { missingProfileIds: string[]; mcpServerNames: readonly string[]; providerIds: string[]; rootKeys: readonly string[] }
): TomlRecord {
  // `current` is a throwaway parse result, so it is updated in place.
  const next = current;
  for (const key of owned.rootKeys) {
    copyOwnedValue(next, original, [key]);
  }
  for (const id of owned.providerIds) {
    copyOwnedValue(next, original, ["model_providers", id]);
  }
  for (const name of owned.mcpServerNames) {
    copyOwnedValue(next, original, ["mcp_servers", name]);
  }
  for (const id of owned.missingProfileIds) {
    copyOwnedValue(next, original, ["profiles", id]);
  }
  return next;
}

function copyOwnedValue(target: TomlRecord, source: TomlRecord, keyPath: string[]): void {
  const sourceParent = recordAt(source, keyPath.slice(0, -1));
  const key = keyPath.at(-1)!;
  if (sourceParent && Object.hasOwn(sourceParent, key)) {
    let parent = target;
    for (const part of keyPath.slice(0, -1)) {
      if (!isRecord(parent[part])) {
        parent[part] = {};
      }
      parent = parent[part] as TomlRecord;
    }
    parent[key] = sourceParent[key];
    return;
  }
  const targetParent = recordAt(target, keyPath.slice(0, -1));
  if (targetParent) {
    delete targetParent[key];
  }
}

function recordAt(value: TomlRecord, keyPath: string[]): TomlRecord | undefined {
  let current: unknown = value;
  for (const part of keyPath) {
    if (!isRecord(current) || !Object.hasOwn(current, part)) {
      return undefined;
    }
    current = current[part];
  }
  return isRecord(current) ? current : undefined;
}

function pruneEmptyTables(value: TomlRecord): TomlRecord {
  const next: TomlRecord = {};
  for (const [key, item] of Object.entries(value)) {
    if (isRecord(item) && !(item instanceof Date)) {
      const pruned = pruneEmptyTables(item);
      if (Object.keys(pruned).length > 0) {
        next[key] = pruned;
      }
      continue;
    }
    next[key] = item;
  }
  return next;
}

function canonicalTomlJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (!isRecord(item) || item instanceof Date) {
      return item;
    }
    return Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]]));
  });
}

function tryParseToml(content: string): TomlRecord | undefined {
  try {
    return parseToml(content) as TomlRecord;
  } catch {
    return undefined;
  }
}

function managedProviderBlockIds(content: string, providerBlockStart: string): string[] {
  const ids: string[] = [];
  let afterMarker = false;
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === providerBlockStart) {
      afterMarker = true;
      continue;
    }
    if (!afterMarker || !trimmed) {
      continue;
    }
    const header = parseTomlTableHeader(line);
    if (header?.length === 2 && header[0] === "model_providers") {
      ids.push(header[1]);
    }
    afterMarker = false;
  }
  return ids;
}

// Splits a TOML document into the root section and one section per table header,
// keeping every line (with its line break) exactly as written.
function splitTomlSections(content: string): TomlSection[] {
  const sections: TomlSection[] = [{ lines: [] }];
  let multilineDelimiter: string | undefined;
  for (const line of content.split(/(?<=\n)/)) {
    const header = multilineDelimiter ? undefined : parseTomlTableHeader(line);
    if (header) {
      sections.push({ lines: [line], path: header });
    } else {
      sections.at(-1)!.lines.push(line);
    }
    multilineDelimiter = nextMultilineDelimiter(line, multilineDelimiter);
  }
  return sections;
}

function nextMultilineDelimiter(line: string, open: string | undefined): string | undefined {
  let state = open;
  for (let index = 0; index < line.length; index += 1) {
    if (state) {
      if (state === '"""' && line[index] === "\\") {
        index += 1;
        continue;
      }
      if (line.startsWith(state, index)) {
        index += state.length - 1;
        state = undefined;
      }
      continue;
    }
    const char = line[index];
    if (char === "#") {
      break;
    }
    if (line.startsWith('"""', index) || line.startsWith("'''", index)) {
      state = line.slice(index, index + 3);
      index += 2;
      continue;
    }
    if (char === '"' || char === "'") {
      index = skipSingleLineString(line, index);
    }
  }
  return state;
}

function skipSingleLineString(line: string, start: number): number {
  const quote = line[start];
  for (let index = start + 1; index < line.length; index += 1) {
    if (quote === '"' && line[index] === "\\") {
      index += 1;
      continue;
    }
    if (line[index] === quote) {
      return index;
    }
  }
  return line.length;
}

// Returns the dotted key path of a `[table]` or `[[array.of.tables]]` header line.
export function parseTomlTableHeader(line: string): string[] | undefined {
  const text = line.trim();
  if (!text.startsWith("[")) {
    return undefined;
  }
  const arrayTable = text.startsWith("[[");
  let index = arrayTable ? 2 : 1;
  const keyPath: string[] = [];
  for (;;) {
    index = skipInlineWhitespace(text, index);
    const key = readTomlKey(text, index);
    if (!key) {
      return undefined;
    }
    keyPath.push(key.value);
    index = skipInlineWhitespace(text, key.end);
    if (text[index] === ".") {
      index += 1;
      continue;
    }
    break;
  }
  const close = arrayTable ? "]]" : "]";
  if (!text.startsWith(close, index)) {
    return undefined;
  }
  const rest = text.slice(index + close.length).trim();
  return rest === "" || rest.startsWith("#") ? keyPath : undefined;
}

function readTomlKey(text: string, start: number): { end: number; value: string } | undefined {
  const quote = text[start];
  if (quote === '"' || quote === "'") {
    const end = skipSingleLineString(text, start);
    if (end >= text.length) {
      return undefined;
    }
    const raw = text.slice(start + 1, end);
    return { end: end + 1, value: quote === '"' ? unescapeBasicString(raw) : raw };
  }
  const match = /^[A-Za-z0-9_-]+/.exec(text.slice(start));
  return match ? { end: start + match[0].length, value: match[0] } : undefined;
}

function unescapeBasicString(raw: string): string {
  try {
    return JSON.parse(`"${raw}"`) as string;
  } catch {
    return raw;
  }
}

function skipInlineWhitespace(text: string, start: number): number {
  let index = start;
  while (text[index] === " " || text[index] === "\t") {
    index += 1;
  }
  return index;
}

function isRootKeyLine(line: string, keys: readonly string[]): boolean {
  const match = /^\s*([A-Za-z0-9_-]+|"[^"]*"|'[^']*')\s*=/.exec(line);
  if (!match) {
    return false;
  }
  const key = match[1].startsWith('"') || match[1].startsWith("'") ? match[1].slice(1, -1) : match[1];
  return keys.includes(key);
}

function isMarkerLine(line: string, shape: CodexOwnedConfigShape): boolean {
  const trimmed = line.trim();
  return shape.markerLines.includes(trimmed) || shape.markerLinePrefixes.some((prefix) => trimmed.startsWith(prefix));
}

function hasPathPrefix(value: string[], prefix: string[]): boolean {
  return prefix.length <= value.length && prefix.every((part, index) => value[index] === part);
}

// Same blank-line policy as the takeover writer, so removed blocks leave no gaps.
function normalizeBlankLines(value: string): string {
  const text = trimLeadingBlankLines(value).replace(/\n{4,}/g, "\n\n\n").trimEnd();
  return text ? `${text}\n` : "";
}

function trailingCommentLines(lines: string[]): string[] {
  let start = lines.length;
  while (start > 1 && /^(?:#.*)?$/.test(lines[start - 1].trim())) {
    start -= 1;
  }
  return lines.slice(start).filter((line) => line.trim().startsWith("#"));
}

function trimLeadingBlankLines(value: string): string {
  return value.replace(/^(?:[ \t]*\r?\n)+/, "");
}

function ensureLineBreak(line: string): string {
  return line.endsWith("\n") ? line : `${line}\n`;
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function isRecord(value: unknown): value is TomlRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
