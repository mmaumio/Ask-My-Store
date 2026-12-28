import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db";
import { generateKeys } from "@/lib/tenants";
import { ShopSchema } from "@/lib/schemas";
import { allowAttempt, fail, fromThisSite, startSession } from "@/lib/owners";
import { hashPassword, sameSecret } from "@/lib/password";

export const runtime = "nodejs";

const BodySchema = ShopSchema.extend({
  email: z.string().trim().toLowerCase().max(254).email("Enter a valid email address"),
  password: z.string().min(10, "Use at least 10 characters for your password").max(200),
  invite_code: z.string().trim().max(200),
});

/**
 * POST /api/owner/signup
 * Creates a shop and its owner. Needs the OWNER_INVITE_CODE, because every
 * shop uses the same Gemini quota and database. Without that variable,
 * sign-up is closed.
 */
export async function POST(req: Request) {
  try {
    if (!fromThisSite(req)) return fail(403, "This request came from another site.");
    const expected = process.env.OWNER_INVITE_CODE;
    if (!expected) return fail(403, "New shops can't sign up yet.");

    const parsed = BodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return fail(400, parsed.error.issues[0].message);
    const { email, password, invite_code, name, website, currency } = parsed.data;

    if (!(await allowAttempt(req, email))) return fail(429, "Too many attempts. Please wait 15 minutes and try again.");
    if (!sameSecret(invite_code, expected)) return fail(403, "That invite code isn't right.");

    const passwordHash = await hashPassword(password);
    const { apiKey, publicKey } = generateKeys();
    const ownerId = await sql.begin(async (tx) => {
      const [taken] = await tx`SELECT 1 FROM owners WHERE email = ${email}`;
      if (taken) return null;
      const [tenant] = await tx<{ id: string }[]>`
        INSERT INTO tenants (name, platform, api_key, public_key, settings)
        VALUES (${name}, 'custom', ${apiKey}, ${publicKey}, ${tx.json({ website, currency })})
        RETURNING id
      `;
      const [owner] = await tx<{ id: string }[]>`
        INSERT INTO owners (tenant_id, email, password_hash)
        VALUES (${tenant.id}, ${email}, ${passwordHash})
        RETURNING id
      `;
      return owner.id;
    });
    if (!ownerId) return fail(409, "There is already an account with this email. Sign in instead.");

    await startSession(ownerId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("sign-up failed", err);
    return fail(500, "Something went wrong on our side. Please try again.");
  }
}
