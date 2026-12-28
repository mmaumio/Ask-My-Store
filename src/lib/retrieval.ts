import { sql, toVectorLiteral } from "./db";
import { embedQuery } from "./ai";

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
// Cosine similarity floor; below this it's noise. gemini-embedding-2 scores even
// unrelated text around 0.6 on the demo catalogue, so this is specific to it.
const MIN_SIMILARITY = 0.63;

/**
 * Tenant-scoped semantic search. Every query is pinned to ONE tenant_id at
 * the SQL level, so a leaked public key can never read another store's
 * catalogue. Cosine distance (`<=>`) rides the HNSW index; the price and
 * stock filters are applied on the joined products row.
 */
export async function retrieve(
  tenantId: string,
  question: string,
  filters: QueryFilters = {}
): Promise<{ products: RetrievedChunk[]; policies: RetrievedPolicy[] }> {
  const vec = toVectorLiteral(await embedQuery(question));

  const [products, policies] = await Promise.all([
    sql<RetrievedChunk[]>`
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
        AND (${filters.inStockOnly !== true} OR p.in_stock = true)
        AND (${filters.minPrice ?? null}::numeric IS NULL OR p.price >= ${filters.minPrice ?? null}::numeric)
        AND (${filters.maxPrice ?? null}::numeric IS NULL OR p.price <= ${filters.maxPrice ?? null}::numeric)
      ORDER BY c.embedding <=> ${vec}::vector
      LIMIT ${PRODUCT_TOP_K}
    `,
    sql<RetrievedPolicy[]>`
      SELECT
        id, kind, title, content,
        1 - (embedding <=> ${vec}::vector) AS similarity
      FROM policies
      WHERE tenant_id = ${tenantId}
      ORDER BY embedding <=> ${vec}::vector
      LIMIT ${POLICY_TOP_K}
    `,
  ]);

  return {
    products: products.filter((r) => Number(r.similarity) >= MIN_SIMILARITY),
    policies: policies.filter((r) => Number(r.similarity) >= MIN_SIMILARITY),
  };
}
