import { NextResponse } from "next/server";
import { z } from "zod";
import { sql, toVectorLiteral } from "@/lib/db";
import { tenantFromApiKey } from "@/lib/tenants";
import { productToChunk, contentHash, type IncomingProduct } from "@/lib/chunking";
import { embedDocuments } from "@/lib/ai";

export const runtime = "nodejs";
export const maxDuration = 120;

const ProductSchema = z.object({
  external_id: z.string().min(1),
  title: z.string().min(1),
  description: z.string().optional(),
  url: z.string().url().optional(),
  image_url: z.string().url().optional(),
  price: z.number().nonnegative().optional(),
  currency: z.string().length(3).optional(),
  in_stock: z.boolean().optional(),
  tags: z.array(z.string()).optional(),
  metadata: z.record(z.unknown()).optional(),
});

const PolicySchema = z.object({
  kind: z.enum(["shipping", "returns", "sizing", "faq", "other"]),
  title: z.string().min(1),
  content: z.string().min(1),
});

const BodySchema = z.object({
  products: z.array(ProductSchema).max(500).default([]),
  policies: z.array(PolicySchema).max(100).default([]),
});

/**
 * POST /api/ingest  (secret key)
 * Bulk upsert of products and policies. Unchanged products (same
 * content_hash) are skipped entirely, so re-syncing a full catalogue only
 * pays for what actually changed.
 */
export async function POST(req: Request) {
  const tenant = await tenantFromApiKey(req);
  if (!tenant) {
    return NextResponse.json({ error: "Invalid or missing API key" }, { status: 401 });
  }

  const parsed = BodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid body", issues: parsed.error.issues },
      { status: 400 }
    );
  }
  const { products, policies } = parsed.data;

  // 1. Work out which products actually changed.
  const hashes = new Map(products.map((p) => [p.external_id, contentHash(p)]));
  const existing = await sql<{ external_id: string; content_hash: string }[]>`
    SELECT external_id, content_hash FROM products
    WHERE tenant_id = ${tenant.id}
      AND external_id = ANY(${products.map((p) => p.external_id)})
  `;
  const unchanged = new Set(
    existing
      .filter((row) => hashes.get(row.external_id) === row.content_hash)
      .map((row) => row.external_id)
  );
  const changed = products.filter((p) => !unchanged.has(p.external_id));

  // 2. Embed only the changed products, one chunk per product.
  const chunkTexts = changed.map((p) => productToChunk(p));
  const embeddings = await embedDocuments(
    changed.map((p, i) => ({ title: p.title, text: chunkTexts[i] }))
  );

  // 3. Upsert products and replace their chunk, atomically per batch.
  await sql.begin(async (tx) => {
    for (let i = 0; i < changed.length; i++) {
      const p = changed[i] as IncomingProduct;
      const [row] = await tx<{ id: string }[]>`
        INSERT INTO products (
          tenant_id, external_id, title, description, url, image_url,
          price, currency, in_stock, tags, metadata, content_hash, updated_at
        ) VALUES (
          ${tenant.id}, ${p.external_id}, ${p.title}, ${p.description ?? ""},
          ${p.url ?? null}, ${p.image_url ?? null}, ${p.price ?? null},
          ${p.currency ?? "GBP"}, ${p.in_stock !== false},
          ${p.tags ?? []}, ${sql.json((p.metadata ?? {}) as never)},
          ${hashes.get(p.external_id)!}, now()
        )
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
        RETURNING id
      `;
      await tx`
        INSERT INTO chunks (tenant_id, product_id, content, embedding)
        VALUES (${tenant.id}, ${row.id}, ${chunkTexts[i]}, ${toVectorLiteral(embeddings[i])}::vector)
        ON CONFLICT (product_id) DO UPDATE SET
          content = EXCLUDED.content,
          embedding = EXCLUDED.embedding,
          created_at = now()
      `;
    }
  });

  // 4. Policies: simple replace-by-title semantics.
  if (policies.length > 0) {
    const policyEmbeddings = await embedDocuments(
      policies.map((p) => ({ title: p.title, text: p.content }))
    );
    await sql.begin(async (tx) => {
      for (let i = 0; i < policies.length; i++) {
        const p = policies[i];
        await tx`DELETE FROM policies WHERE tenant_id = ${tenant.id} AND title = ${p.title}`;
        await tx`
          INSERT INTO policies (tenant_id, kind, title, content, embedding)
          VALUES (${tenant.id}, ${p.kind}, ${p.title}, ${p.content},
                  ${toVectorLiteral(policyEmbeddings[i])}::vector)
        `;
      }
    });
  }

  return NextResponse.json({
    ok: true,
    received: products.length,
    embedded: changed.length,
    skipped_unchanged: unchanged.size,
    policies: policies.length,
  });
}
