import { NextResponse } from "next/server";
import { sql, toVectorLiteral } from "@/lib/db";
import { embedDocuments } from "@/lib/ai";
import { productToChunk } from "@/lib/chunking";

export const runtime = "nodejs";
export const maxDuration = 300;

const BATCH = 100;

/**
 * GET /api/cron/reconcile  (Vercel Cron, protected by CRON_SECRET)
 * Safety net for anything the webhooks missed:
 *   1. Products with NO chunk (failed embed, interrupted ingest) get embedded.
 *   2. Products whose row is newer than their chunk get re-embedded.
 * Runs across all tenants, in bounded batches, so it stays inside the
 * function limit even with large catalogues.
 */
export async function GET(req: Request) {
  const auth = req.headers.get("authorization");
  // Without the secret configured, "Bearer undefined" would match.
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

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
    }[]
  >`
    SELECT p.id, p.tenant_id, p.external_id, p.title, p.description, p.url,
           p.image_url, p.price::text, p.currency, p.in_stock, p.tags, p.metadata
    FROM products p
    LEFT JOIN chunks c ON c.product_id = p.id
    WHERE c.id IS NULL OR p.updated_at > c.created_at
    ORDER BY p.updated_at ASC
    LIMIT ${BATCH}
  `;

  let reembedded = 0;
  if (stale.length > 0) {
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
    const embeddings = await embedDocuments(
      stale.map((p, i) => ({ title: p.title, text: texts[i] }))
    );

    await sql.begin(async (tx) => {
      for (let i = 0; i < stale.length; i++) {
        await tx`
          INSERT INTO chunks (tenant_id, product_id, content, embedding)
          VALUES (${stale[i].tenant_id}, ${stale[i].id}, ${texts[i]},
                  ${toVectorLiteral(embeddings[i])}::vector)
          ON CONFLICT (product_id) DO UPDATE SET
            content = EXCLUDED.content,
            embedding = EXCLUDED.embedding,
            created_at = now()
        `;
      }
    });
    reembedded = stale.length;
  }

  return NextResponse.json({
    ok: true,
    reembedded,
    remaining_hint: stale.length === BATCH ? "more stale rows likely; next run will continue" : "clean",
  });
}
