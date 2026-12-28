import { NextResponse } from "next/server";
import { countPending, embedPending } from "@/lib/catalogue";
import { ownerRoute } from "@/lib/owners";

export const runtime = "nodejs";
export const maxDuration = 60;

const BATCH = 20;

/**
 * POST /api/owner/process
 * Prepares the next few uploaded products for search. The dashboard calls
 * this until nothing is pending, and waits a little when it answers "busy".
 */
export const POST = ownerRoute(async (_req, shop) => {
  let busy = false;
  try {
    await embedPending(BATCH, shop.tenant_id);
  } catch (err) {
    console.error("embedding failed:", err instanceof Error ? err.message : err);
    busy = true; // almost always Gemini's per-minute or daily limit
  }
  return NextResponse.json({ busy, pending: await countPending(shop.tenant_id) });
});
