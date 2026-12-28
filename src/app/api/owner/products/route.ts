import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db";
import { CatalogueFullError, countPending, saveProducts } from "@/lib/catalogue";
import { MAX_PRODUCTS_PER_SHOP, OwnerProductSchema, UPLOAD_BATCH } from "@/lib/schemas";
import { fail, ownerRoute } from "@/lib/owners";

export const runtime = "nodejs";
export const maxDuration = 60;

const PAGE_SIZE = 25;

/** GET /api/owner/products?q=&page= */
export const GET = ownerRoute(async (req, shop) => {
  const params = new URL(req.url).searchParams;
  const search = (params.get("q") ?? "").trim().slice(0, 100);
  const page = Math.min(Math.max(1, Math.trunc(Number(params.get("page"))) || 1), 1000);
  const like = `%${search.replace(/[\\%_]/g, "\\$&")}%`;

  const products = await sql`
    SELECT p.external_id, p.title, p.description, p.url, p.image_url, p.price::float8 AS price,
           p.currency, p.in_stock, p.tags, p.metadata,
           (c.id IS NOT NULL AND p.updated_at <= c.created_at) AS ready
    FROM products p LEFT JOIN chunks c ON c.product_id = p.id
    WHERE p.tenant_id = ${shop.tenant_id} AND p.title ILIKE ${like}
    ORDER BY lower(p.title), p.external_id
    LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}
  `;
  const [counts] = await sql<{ total: number; matching: number }[]>`
    SELECT count(*)::int AS total, (count(*) FILTER (WHERE title ILIKE ${like}))::int AS matching
    FROM products WHERE tenant_id = ${shop.tenant_id}
  `;
  return NextResponse.json({
    products,
    ...counts,
    pending: await countPending(shop.tenant_id),
    pages: Math.max(1, Math.ceil(counts.matching / PAGE_SIZE)),
  });
});

/** POST /api/owner/products: add or update a batch of products. */
export const POST = ownerRoute(async (req, shop) => {
  const parsed = z
    .object({ products: z.array(OwnerProductSchema).min(1).max(UPLOAD_BATCH) })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    const { path, message } = parsed.error.issues[0];
    return fail(400, `Some product details aren't valid (${path.slice(-1)[0] ?? "file"}: ${message}).`);
  }
  try {
    return NextResponse.json(await saveProducts(shop.tenant_id, parsed.data.products));
  } catch (err) {
    if (err instanceof CatalogueFullError) {
      return fail(409, `A shop can hold up to ${MAX_PRODUCTS_PER_SHOP.toLocaleString("en")} products for now.`);
    }
    throw err;
  }
});

/**
 * DELETE /api/owner/products
 * {"external_id": "..."} deletes one product. {"keep": ["...", ...]} deletes
 * every product that isn't listed, for owners who upload their whole
 * catalogue again.
 */
export const DELETE = ownerRoute(async (req, shop) => {
  const parsed = z
    .union([
      z.object({ external_id: z.string().min(1) }).strict(),
      z.object({ keep: z.array(z.string()).min(1).max(MAX_PRODUCTS_PER_SHOP) }).strict(),
    ])
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(400, "Nothing to delete was given.");

  const body = parsed.data;
  const result =
    "keep" in body
      ? await sql`DELETE FROM products WHERE tenant_id = ${shop.tenant_id} AND NOT (external_id = ANY(${body.keep}::text[]))`
      : await sql`DELETE FROM products WHERE tenant_id = ${shop.tenant_id} AND external_id = ${body.external_id}`;
  return NextResponse.json({ deleted: result.count });
});
