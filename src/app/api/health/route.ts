import { NextResponse } from "next/server";
import { sql } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/health
 * Used after each release to confirm which version is live and that its
 * database is reachable and migrated. Reports no error details.
 */
export async function GET() {
  let database = false;
  try {
    const [row] = await sql<{ ready: boolean }[]>`
      SELECT EXISTS (SELECT 1 FROM schema_migrations) AS ready
    `;
    database = row.ready;
  } catch (err) {
    console.error("health check failed", err);
  }
  return NextResponse.json(
    { ok: database, database, commit: process.env.VERCEL_GIT_COMMIT_SHA ?? null },
    { status: database ? 200 : 503, headers: { "Cache-Control": "no-store" } }
  );
}
