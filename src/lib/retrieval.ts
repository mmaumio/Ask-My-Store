import { sql, toVectorLiteral } from "./db";
import { embedQueries, type ChatTurn } from "./ai";
import type { PriceRange } from "./price";

export type QueryFilters = {
  minPrice?: number;
  maxPrice?: number;
  inStockOnly?: boolean;
};

export type RetrievedChunk = {
  product_id: string;
  title: string;
  content: string;
  url: string | null;
  image_url: string | null;
  price: string | null;
  currency: string;
  in_stock: boolean;
  similarity: number;
};

export type RetrievedPolicy = {
  id: string;
  kind: string;
  title: string;
  content: string;
  similarity: number;
};

const PRODUCT_TOP_K = 6;
const POLICY_TOP_K = 2;
const MAX_PRODUCTS = 10;
const MAX_POLICIES = 3;
// Cosine similarity floor; below this it's noise. gemini-embedding-2 scores even
// unrelated text around 0.6 on the demo catalogue, so this is specific to it.
const MIN_SIMILARITY = 0.63;

/**
 * Tenant-scoped semantic search. Every query is pinned to ONE tenant_id at
 * the SQL level, so a leaked public key can never read another store's
 * catalogue. Cosine distance (`<=>`) rides the HNSW index; the price and
 * stock filters are applied on the joined products row.
 *
 * `asked` is a price limit found in the question itself. Matches inside it
 * come first, but the others stay available, because "is the jacket under
 * £200?" needs the £249 jacket to be answered.
 *
 * A follow-up such as "do you have it in blue?" says little on its own, so
 * with history we also search with the previous question added, and always
 * include the products the shopper was just shown.
 */
export async function retrieve(
  tenantId: string,
  question: string,
  opts: {
    filters?: QueryFilters;
    asked?: PriceRange;
    history?: ChatTurn[];
    shownProductIds?: string[];
  } = {}
): Promise<{ products: RetrievedChunk[]; policies: RetrievedPolicy[] }> {
  const { filters = {}, asked = {}, history = [], shownProductIds = [] } = opts;
  const hasAsked = asked.min !== undefined || asked.max !== undefined;

  const searches = [question];
  const previous = history[history.length - 1];
  if (previous) searches.push(`${previous.question} ${question}`);
  const vectors = (await embedQueries(searches)).map(toVectorLiteral);

  const [shown, productLists, policyLists] = await Promise.all([
    shownProductIds.length
      ? searchProducts(tenantId, vectors[0], filters, {}, shownProductIds)
      : [],
    Promise.all(
      vectors.flatMap((vec) => [
        ...(hasAsked ? [searchProducts(tenantId, vec, filters, asked)] : []),
        searchProducts(tenantId, vec, filters),
      ])
    ),
    Promise.all(vectors.map((vec) => searchPolicies(tenantId, vec))),
  ]);

  const relevant = <T extends { similarity: number }>(rows: T[]) =>
    rows.filter((r) => Number(r.similarity) >= MIN_SIMILARITY);

  return {
    // What the shopper was just shown is relevant whatever it scores.
    products: uniqueBy(
      [...shown, ...interleave(productLists.map(relevant))],
      (p) => p.product_id
    ).slice(0, MAX_PRODUCTS),
    policies: uniqueBy(interleave(policyLists.map(relevant)), (p) => p.id).slice(0, MAX_POLICIES),
  };
}

function searchProducts(
  tenantId: string,
  vec: string,
  filters: QueryFilters,
  asked: PriceRange = {},
  onlyIds: string[] | null = null
) {
  const min = Math.max(filters.minPrice ?? 0, asked.min ?? 0) || null;
  const maxes = [filters.maxPrice, asked.max].filter((n): n is number => n !== undefined);
  const max = maxes.length ? Math.min(...maxes) : null;

  return sql<RetrievedChunk[]>`
    SELECT
      p.id AS product_id,
      p.title,
      c.content,
      p.url,
      p.image_url,
      p.price::text,
      p.currency,
      p.in_stock,
      1 - (c.embedding <=> ${vec}::vector) AS similarity
    FROM chunks c
    JOIN products p ON p.id = c.product_id
    WHERE c.tenant_id = ${tenantId}
      AND (${onlyIds}::uuid[] IS NULL OR p.id = ANY(${onlyIds}::uuid[]))
      AND (${filters.inStockOnly !== true} OR p.in_stock = true)
      AND (${min}::numeric IS NULL OR p.price >= ${min}::numeric)
      AND (${max}::numeric IS NULL OR p.price <= ${max}::numeric)
    ORDER BY c.embedding <=> ${vec}::vector
    LIMIT ${PRODUCT_TOP_K}
  `;
}

function searchPolicies(tenantId: string, vec: string) {
  return sql<RetrievedPolicy[]>`
    SELECT
      id, kind, title, content,
      1 - (embedding <=> ${vec}::vector) AS similarity
    FROM policies
    WHERE tenant_id = ${tenantId}
    ORDER BY embedding <=> ${vec}::vector
    LIMIT ${POLICY_TOP_K}
  `;
}

/** Best of each list first, so no single search crowds out the others. */
function interleave<T>(lists: T[][]): T[] {
  const longest = Math.max(0, ...lists.map((l) => l.length));
  return Array.from({ length: longest }, (_, i) =>
    lists.flatMap((l) => (i < l.length ? [l[i]] : []))
  ).flat();
}

function uniqueBy<T>(rows: T[], key: (row: T) => string): T[] {
  const seen = new Set<string>();
  return rows.filter((r) => !seen.has(key(r)) && seen.add(key(r)));
}
