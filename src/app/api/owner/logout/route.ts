import { NextResponse } from "next/server";
import { endSession, fail, fromThisSite } from "@/lib/owners";

export const runtime = "nodejs";

/** POST /api/owner/logout */
export async function POST(req: Request) {
  if (!fromThisSite(req)) return fail(403, "This request came from another site.");
  await endSession();
  return NextResponse.json({ ok: true });
}
