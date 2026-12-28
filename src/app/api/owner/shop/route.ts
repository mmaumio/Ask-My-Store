import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { ShopSchema } from "@/lib/schemas";
import { fail, ownerRoute } from "@/lib/owners";

export const runtime = "nodejs";

/** PUT /api/owner/shop: the shop's name, website and currency. */
export const PUT = ownerRoute(async (req, shop) => {
  const parsed = ShopSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(400, parsed.error.issues[0].message);
  const { name, website, currency } = parsed.data;
  await sql`
    UPDATE tenants SET name = ${name}, settings = settings || ${sql.json({ website, currency })}
    WHERE id = ${shop.tenant_id}
  `;
  return NextResponse.json({ name, website, currency });
});
