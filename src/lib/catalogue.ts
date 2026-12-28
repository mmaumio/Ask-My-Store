import { sql, toVectorLiteral } from "./db";
import { embedDocuments } from "./ai";
import { contentHash, productToChunk, type IncomingProduct } from "./chunking";
import { MAX_PRODUCTS_PER_SHOP } from "./schemas";

export class CatalogueFullError extends Error {}

/**
 * Save products straight away and leave the slow part, embedding, to
 * embedPending(). A product counts as pending until its chunk is at least as
 * new as its row, which is also what the nightly reconcile looks for, so an
 * upload that is interrupted finishes by itself.
 */
export async function saveProducts(tenantId: string, incoming: IncomingProduct[]) {
  // The last row wins when an id appears twice.
  const products = Array.from(new Map(incoming.map((p) => [p.external_id, p])).values());
  const rows = products.map((p) => ({
    external_id: p.external_id,
    title: p.title,
    description: p.description ?? "",
    url: p.url ?? null,
    image_url: p.image_url ?? null,
    price: p.price ?? null,
    currency: p.currency ?? "GBP",
    in_stock: p.in_stock !== false,
    tags: p.tags ?? [],
    metadata: p.metadata ?? {},
    content_hash: contentHash(p),
    chunk: productToChunk(p),
  }));

  return sql.begin(async (tx) => {
    // The lock keeps two uploads at once from both passing the size check.
    await tx`SELECT id FROM tenants WHERE id = ${tenantId} FOR UPDATE`;
    const [{ total }] = await tx<{ total: number }[]>`
      SELECT count(*)::int AS total FROM (
        SELECT external_id FROM products WHERE tenant_id = ${tenantId}
        UNION
        SELECT unnest(${rows.map((r) => r.external_id)}::text[])
      ) ids
    `;
    if (total > MAX_PRODUCTS_PER_SHOP) throw new CatalogueFullError();

    const saved = await tx<{ added: boolean }[]>`
      WITH incoming AS (
        SELECT * FROM jsonb_to_recordset(${tx.json(rows as never)}) AS r(
          external_id text, title text, description text, url text, image_url text,
          price numeric, currency text, in_stock boolean, tags text[],
          metadata jsonb, content_hash text, chunk text
        )
      ), saved AS (
        INSERT INTO products (
          tenant_id, external_id, title, description, url, image_url,
          price, currency, in_stock, tags, metadata, content_hash, updated_at
        )
        SELECT ${tenantId}, external_id, title, description, url, image_url,
               price, currency, in_stock, tags, metadata, content_hash, now()
        FROM incoming
        ON CONFLICT (tenant_id, external_id) DO UPDATE SET
          title = EXCLUDED.title,
          description = EXCLUDED.description,
          url = EXCLUDED.url,
          image_url = EXCLUDED.image_url,
          price = EXCLUDED.price,
          currency = EXCLUDED.currency,
          in_stock = EXCLUDED.in_stock,
          tags = EXCLUDED.tags,
          metadata = EXCLUDED.metadata,
          content_hash = EXCLUDED.content_hash,
          updated_at = now()
        WHERE products.content_hash <> EXCLUDED.content_hash
        RETURNING id, external_id, (xmax = 0) AS added
      ), refreshed AS (
        -- Shoppers get the new price and stock at once; only the search
        -- position waits for the new embedding.
        UPDATE chunks c SET content = i.chunk
        FROM saved s JOIN incoming i USING (external_id)
        WHERE c.product_id = s.id
      )
      SELECT added FROM saved
    `;
    const added = saved.filter((r) => r.added).length;
    return {
      added,
      updated: saved.length - added,
      unchanged: rows.length - saved.length,
    };
  });
}

export async function countPending(tenantId: string): Promise<number> {
  const [{ pending }] = await sql<{ pending: number }[]>`
    SELECT count(*)::int AS pending
    FROM products p LEFT JOIN chunks c ON c.product_id = p.id
    WHERE p.tenant_id = ${tenantId} AND (c.id IS NULL OR p.updated_at > c.created_at)
  `;
  return pending;
}

/** Embed up to `limit` pending products, for one shop or for all of them. */
export async function embedPending(limit: number, tenantId: string | null = null): Promise<number> {
  const stale = await sql<
    {
      id: string;
      tenant_id: string;
      external_id: string;
      title: string;
      description: string;
      url: string | null;
      image_url: string | null;
      price: string | null;
      currency: string;
      in_stock: boolean;
      tags: string[];
      metadata: Record<string, unknown>;
      content_hash: string;
    }[]
  >`
    SELECT p.id, p.tenant_id, p.external_id, p.title, p.description, p.url,
           p.image_url, p.price::text, p.currency, p.in_stock, p.tags, p.metadata,
           p.content_hash
    FROM products p
    LEFT JOIN chunks c ON c.product_id = p.id
    WHERE (${tenantId}::uuid IS NULL OR p.tenant_id = ${tenantId}::uuid)
      AND (c.id IS NULL OR p.updated_at > c.created_at)
    ORDER BY p.updated_at ASC
    LIMIT ${limit}
  `;
  if (stale.length === 0) return 0;

  const texts = stale.map((p) =>
    productToChunk({
      external_id: p.external_id,
      title: p.title,
      description: p.description,
      url: p.url ?? undefined,
      image_url: p.image_url ?? undefined,
      price: p.price ? Number(p.price) : undefined,
      currency: p.currency,
      in_stock: p.in_stock,
      tags: p.tags,
      metadata: p.metadata,
    })
  );
  // No retries here: the callers decide how long to wait when Google is busy.
  const embeddings = await embedDocuments(
    stale.map((p, i) => ({ title: p.title, text: texts[i] })),
    { maxRetries: 0 }
  );

  await sql.begin(async (tx) => {
    for (let i = 0; i < stale.length; i++) {
      // Skip a product that was changed or deleted while it was being embedded.
      await tx`
        INSERT INTO chunks (tenant_id, product_id, content, embedding)
        SELECT tenant_id, id, ${texts[i]}, ${toVectorLiteral(embeddings[i])}::vector
        FROM products
        WHERE id = ${stale[i].id} AND content_hash = ${stale[i].content_hash}
        ON CONFLICT (product_id) DO UPDATE SET
          content = EXCLUDED.content,
          embedding = EXCLUDED.embedding,
          created_at = now()
      `;
    }
  });
  return stale.length;
}
