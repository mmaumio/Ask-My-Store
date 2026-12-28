import { createHash, randomBytes } from "crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { sql } from "./db";

const COOKIE = "ams_session";
const SESSION_DAYS = 30;

export type OwnerShop = {
  owner_id: string;
  email: string;
  tenant_id: string;
  name: string;
  platform: string;
  public_key: string;
  settings: { website?: string; currency?: string };
};

/* ---------- sessions ---------- */

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export async function startSession(ownerId: string) {
  const token = randomBytes(32).toString("base64url");
  await sql`DELETE FROM owner_sessions WHERE expires_at < now()`;
  await sql`
    INSERT INTO owner_sessions (token_hash, owner_id, expires_at)
    VALUES (${hashToken(token)}, ${ownerId}, now() + ${`${SESSION_DAYS} days`}::interval)
  `;
  cookies().set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 86400,
  });
}

export async function endSession() {
  const token = cookies().get(COOKIE)?.value;
  if (token) await sql`DELETE FROM owner_sessions WHERE token_hash = ${hashToken(token)}`;
  cookies().delete(COOKIE);
}

/** The signed-in owner and their shop. Everything in the dashboard is pinned to this tenant_id. */
export async function currentShop(): Promise<OwnerShop | null> {
  const token = cookies().get(COOKIE)?.value;
  if (!token) return null;
  const [row] = await sql<OwnerShop[]>`
    SELECT o.id AS owner_id, o.email, t.id AS tenant_id, t.name, t.platform, t.public_key, t.settings
    FROM owner_sessions s
    JOIN owners o ON o.id = s.owner_id
    JOIN tenants t ON t.id = o.tenant_id
    WHERE s.token_hash = ${hashToken(token)} AND s.expires_at > now()
  `;
  return row ?? null;
}

/* ---------- request helpers ---------- */

export const fail = (status: number, error: string) => NextResponse.json({ error }, { status });

/** Refuse changes sent from another website using the owner's cookie. */
export function fromThisSite(req: Request): boolean {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  return !!origin && URL.canParse(origin) && new URL(origin).host === host;
}

/**
 * Wrap a dashboard endpoint: checks where the request came from and who is
 * signed in, and turns an unexpected error into a readable message.
 */
export function ownerRoute(handler: (req: Request, shop: OwnerShop) => Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    try {
      if (req.method !== "GET" && !fromThisSite(req)) return fail(403, "This request came from another site.");
      const shop = await currentShop();
      if (!shop) return fail(401, "You have been signed out. Please sign in again.");
      return await handler(req, shop);
    } catch (err) {
      console.error("dashboard request failed", err);
      return fail(500, "Something went wrong on our side. Please try again.");
    }
  };
}

const WINDOW = "15 minutes";

/** Count this attempt and say whether the visitor may continue. */
export async function allowAttempt(req: Request, email: string): Promise<boolean> {
  const ip = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
  const limits = [
    { key: hashToken(`ip:${ip}`), max: 30 },
    { key: hashToken(`email:${email}`), max: 10 },
  ];
  await sql`DELETE FROM auth_attempts WHERE created_at < now() - ${WINDOW}::interval`;
  await sql`INSERT INTO auth_attempts (key_hash) SELECT unnest(${limits.map((l) => l.key)}::text[])`;
  const counts = await sql<{ key_hash: string; n: number }[]>`
    SELECT key_hash, count(*)::int AS n FROM auth_attempts
    WHERE key_hash = ANY(${limits.map((l) => l.key)}::text[])
    GROUP BY key_hash
  `;
  return limits.every((l) => (counts.find((c) => c.key_hash === l.key)?.n ?? 0) <= l.max);
}

export async function clearAttempts(email: string) {
  await sql`DELETE FROM auth_attempts WHERE key_hash = ${hashToken(`email:${email}`)}`;
}
