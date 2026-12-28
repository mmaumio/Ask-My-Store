import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db";
import { allowAttempt, clearAttempts, fail, fromThisSite, startSession } from "@/lib/owners";
import { verifyPassword } from "@/lib/password";

export const runtime = "nodejs";

const BodySchema = z.object({
  email: z.string().trim().toLowerCase().max(254),
  password: z.string().max(200),
});

/** POST /api/owner/login */
export async function POST(req: Request) {
  try {
    if (!fromThisSite(req)) return fail(403, "This request came from another site.");
    const parsed = BodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return fail(400, "Enter your email and password.");
    const { email, password } = parsed.data;

    if (!(await allowAttempt(req, email))) return fail(429, "Too many attempts. Please wait 15 minutes and try again.");
    const [owner] = await sql<{ id: string; password_hash: string }[]>`
      SELECT id, password_hash FROM owners WHERE email = ${email}
    `;
    if (!(await verifyPassword(password, owner?.password_hash))) {
      return fail(401, "That email and password don't match.");
    }
    await clearAttempts(email);
    await startSession(owner.id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("sign-in failed", err);
    return fail(500, "Something went wrong on our side. Please try again.");
  }
}
