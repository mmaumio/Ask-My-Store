import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { embedPending } from "@/lib/catalogue";

export const runtime = "nodejs";
export const maxDuration = 300;

const BATCH = 100;
const MAX_BATCHES = 10;
const TIME_BUDGET_MS = 200_000;

/**
 * GET /api/cron/reconcile  (Vercel Cron, protected by CRON_SECRET)
 * Safety net for anything the webhooks missed and for dashboard uploads that
 * were interrupted or ran into Google's rate limit:
 *   1. Products with NO chunk (failed embed, interrupted upload) get embedded.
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

  const started = Date.now();
  let reembedded = 0;
  let stopped: string | null = null;
  try {
    for (let i = 0; i < MAX_BATCHES && Date.now() - started < TIME_BUDGET_MS; i++) {
      const count = await embedPending(BATCH);
      reembedded += count;
      if (count < BATCH) break;
    }
  } catch (err) {
    // Usually the embedding rate limit. What is left waits for the next run.
    console.error("reconcile stopped early:", err instanceof Error ? err.message : err);
    stopped = "embedding failed; next run will continue";
  }

  const [{ remaining }] = await sql<{ remaining: number }[]>`
    SELECT count(*)::int AS remaining
    FROM products p LEFT JOIN chunks c ON c.product_id = p.id
    WHERE c.id IS NULL OR p.updated_at > c.created_at
  `;
  return NextResponse.json(
    { ok: stopped === null, reembedded, remaining, ...(stopped ? { stopped } : {}) },
    { status: stopped ? 503 : 200 }
  );
}
