// Resolves a bare model id ("gpt-6.2-astra", "baosiai/claude-opus-5-5") to one catalog
// record when the id is not qualified by a provider the catalog knows. Relays and
// self-hosted gateways republish the makers' ids under arbitrary hosts, so the catalog
// usually lists the same bare id under several owners (the maker plus a few resellers
// that registered their own copy). The record most resellers merged into is the maker's;
// a tie between equally obscure records stays ambiguous rather than guessing.

// Catalog owner → provider ids that publish that owner's first-party records and prices.
const makerProviderIds: Record<string, string[]> = {
  ai21: ["ai21"],
  alibaba: ["alibaba", "alibaba-cn", "qwen", "dashscope"],
  amazon: ["amazon", "amazon-bedrock", "bedrock"],
  anthropic: ["anthropic"],
  cohere: ["cohere"],
  deepseek: ["deepseek", "deepseek-ai"],
  google: ["google", "gemini", "google-vertex"],
  "meta-llama": ["meta-llama", "meta", "llama"],
  minimax: ["minimax", "minimaxai"],
  mistral: ["mistral", "mistralai"],
  moonshotai: ["moonshotai", "moonshotai-cn", "moonshot"],
  openai: ["openai"],
  perplexity: ["perplexity"],
  "x-ai": ["x-ai", "xai"],
  xiaomi: ["xiaomi"],
  "z-ai": ["z-ai", "zai", "zhipuai", "zai-org"]
};

export type CatalogModelCandidate = {
  /** Canonical owner of the record, e.g. "openai" for "openai/gpt-6.2-astra". */
  owner: string;
  /** How many providers merged into the record. */
  providerCount: number;
};

export function catalogMakerProviderIds(owner: string): string[] {
  const normalizedOwner = normalizeCatalogModelToken(owner);
  return makerProviderIds[normalizedOwner] ?? (normalizedOwner ? [normalizedOwner] : []);
}

export function normalizeCatalogModelToken(value: string): string {
  return String(value || "")
    .trim()
    .replace(/^hf:/i, "")
    .replace(/^@/, "")
    .replace(/[_\s]+/g, "-")
    .replace(/-+/g, "-")
    .toLowerCase();
}

/** The last path segment of a model id, normalized. */
export function catalogBareModelKey(value: string): string {
  const segments = String(value || "").split("/").map(normalizeCatalogModelToken).filter(Boolean);
  return segments.at(-1) ?? "";
}

/**
 * A looser key that also treats "claude-opus-5.5" and "claude-opus-5-5" as one model and
 * drops dated snapshot suffixes ("-20260801", "-2026-08-01").
 */
export function catalogLooseModelKey(value: string): string {
  return catalogBareModelKey(value)
    .replace(/\./g, "-")
    .replace(/-(?:\d{4}-\d{2}-\d{2}|\d{8})$/, "");
}

export function pickCatalogModelCandidate<T>(
  candidates: readonly T[],
  describe: (candidate: T) => CatalogModelCandidate
): T | undefined {
  if (candidates.length <= 1) {
    return candidates[0];
  }
  const ranked = candidates
    .map((candidate) => ({ candidate, ...describe(candidate) }))
    .sort((left, right) => right.providerCount - left.providerCount);
  const top = ranked[0]!;
  if (top.providerCount > ranked[1]!.providerCount) {
    return top.candidate;
  }
  const tied = ranked.filter((item) => item.providerCount === top.providerCount);
  const makers = tied.filter((item) => Object.hasOwn(makerProviderIds, normalizeCatalogModelToken(item.owner)));
  return makers.length === 1 ? makers[0]!.candidate : undefined;
}

/** Bare-id index over catalog records, resolved with {@link pickCatalogModelCandidate}. */
export class CatalogModelKeyIndex<T> {
  private readonly bare = new Map<string, T[]>();
  private readonly loose = new Map<string, T[]>();
  private readonly resolved = new Map<string, T | undefined>();

  constructor(private readonly describe: (candidate: T) => CatalogModelCandidate) {}

  add(modelIds: readonly string[], candidate: T): void {
    const bareKeys = new Set(modelIds.map(catalogBareModelKey).filter(Boolean));
    for (const key of bareKeys) {
      addCandidate(this.bare, key, candidate);
    }
    const looseKeys = new Set(modelIds.map(catalogLooseModelKey).filter(Boolean));
    for (const key of looseKeys) {
      addCandidate(this.loose, key, candidate);
    }
    this.resolved.clear();
  }

  find(model: string): T | undefined {
    const bareKey = catalogBareModelKey(model);
    if (!bareKey) {
      return undefined;
    }
    const cacheKey = `bare:${bareKey}`;
    if (this.resolved.has(cacheKey)) {
      return this.resolved.get(cacheKey);
    }
    const bareCandidates = this.bare.get(bareKey);
    const looseCandidates = this.loose.get(catalogLooseModelKey(model));
    // An exact bare id that is ambiguous stays ambiguous: the loose key would only widen it.
    const result = bareCandidates
      ? pickCatalogModelCandidate(bareCandidates, this.describe)
      : looseCandidates
        ? pickCatalogModelCandidate(looseCandidates, this.describe)
        : undefined;
    this.resolved.set(cacheKey, result);
    return result;
  }
}

function addCandidate<T>(map: Map<string, T[]>, key: string, candidate: T): void {
  const list = map.get(key);
  if (!list) {
    map.set(key, [candidate]);
  } else if (!list.includes(candidate)) {
    list.push(candidate);
  }
}
