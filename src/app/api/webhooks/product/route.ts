import { NextResponse } from "next/server";
import { z } from "zod";
import { sql, toVectorLiteral } from "@/lib/db";
import { tenantFromApiKey } from "@/lib/tenants";
import { productToChunk, contentHash } from "@/lib/chunking";
import { embedDocuments } from "@/lib/ai";

export const runtime = "nodejs";
export const maxDuration = 30;

const BodySchema = z.object({
  event: z.enum(["product.created", "product.updated", "product.deleted"]),
  product: z.object({
    external_id: z.string().min(1),
    title: z.string().optional(),
    description: z.string().optional(),
    url: z.string().url().optional(),
    image_url: z.string().url().optional(),
    price: z.number().nonnegative().optional(),
    currency: z.string().length(3).optional(),
    in_stock: z.boolean().optional(),
    tags: z.array(z.string()).optional(),
    metadata: z.record(z.unknown()).optional(),
  }),
});

/**
 * POST /api/webhooks/product  (secret key)
 * Single-product, real-time sync. Point your Shopify webhook forwarder or
 * WooCommerce action hook here so price and stock changes land in the index
 * within seconds instead of waiting for the nightly reconcile.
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
  const { event, product } = parsed.data;

  if (event === "product.deleted") {
    await sql`
      DELETE FROM products
      WHERE tenant_id = ${tenant.id} AND external_id = ${product.external_id}
    `; // chunks cascade
    return NextResponse.json({ ok: true, action: "deleted" });
  }

  if (!product.title) {
    return NextResponse.json(
      { error: "title is required for created/updated events" },
      { status: 400 }
    );
  }
  const full = { ...product, title: product.title };
  const hash = contentHash(full);

  // Skip if nothing meaningful changed (webhook storms are real).
  const [existing] = await sql<{ content_hash: string }[]>`
    SELECT content_hash FROM products
    WHERE tenant_id = ${tenant.id} AND external_id = ${product.external_id}
  `;
  if (existing?.content_hash === hash) {
    return NextResponse.json({ ok: true, action: "skipped_unchanged" });
  }

  const chunkText = productToChunk(full);
  const [embedding] = await embedDocuments([{ title: full.title, text: chunkText }]);

  await sql.begin(async (tx) => {
    const [row] = await tx<{ id: string }[]>`
      INSERT INTO products (
        tenant_id, external_id, title, description, url, image_url,
        price, currency, in_stock, tags, metadata, content_hash, updated_at
      ) VALUES (
        ${tenant.id}, ${full.external_id}, ${full.title}, ${full.description ?? ""},
        ${full.url ?? null}, ${full.image_url ?? null}, ${full.price ?? null},
        ${full.currency ?? "GBP"}, ${full.in_stock !== false},
        ${full.tags ?? []}, ${sql.json((full.metadata ?? {}) as never)}, ${hash}, now()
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
      VALUES (${tenant.id}, ${row.id}, ${chunkText}, ${toVectorLiteral(embedding)}::vector)
      ON CONFLICT (product_id) DO UPDATE SET
        content = EXCLUDED.content,
        embedding = EXCLUDED.embedding,
        created_at = now()
    `;
  });

  return NextResponse.json({ ok: true, action: "upserted" });
}
