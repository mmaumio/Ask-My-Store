import { sql } from "./db";

export type Tenant = {
  id: string;
  name: string;
  platform: "shopify" | "woocommerce" | "custom";
  settings: Record<string, unknown>;
};

/**
 * Resolve a tenant from the SECRET api key. Used by /api/ingest,
 * /api/webhooks/product and anything else server-to-server.
 * Accepts either `Authorization: Bearer ams_sk_...` or `x-api-key`.
 */
export async function tenantFromApiKey(req: Request): Promise<Tenant | null> {
  const key = bearerOrHeader(req, "x-api-key");
  if (!key || !key.startsWith("ams_sk_")) return null;

  const rows = await sql<Tenant[]>`
    SELECT id, name, platform, settings
    FROM tenants
    WHERE api_key = ${key}
    LIMIT 1
  `;
  return rows[0] ?? null;
}

/**
 * Resolve a tenant from the PUBLIC key that ships inside widget.js.
 * Public keys can only ask questions; they can never write.
 */
export async function tenantFromPublicKey(req: Request): Promise<Tenant | null> {
  const key =
    bearerOrHeader(req, "x-public-key") ??
    new URL(req.url).searchParams.get("key");
  if (!key || !key.startsWith("ams_pk_")) return null;

  const rows = await sql<Tenant[]>`
    SELECT id, name, platform, settings
    FROM tenants
    WHERE public_key = ${key}
    LIMIT 1
  `;
  return rows[0] ?? null;
}

function bearerOrHeader(req: Request, headerName: string): string | null {
  const auth = req.headers.get("authorization");
  if (auth?.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return req.headers.get(headerName);
}

/** Generate a key pair for a new tenant (used by scripts/seed.ts). */
export function generateKeys() {
  const rand = () =>
    Array.from(crypto.getRandomValues(new Uint8Array(24)))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  return { apiKey: `ams_sk_${rand()}`, publicKey: `ams_pk_${rand()}` };
}
