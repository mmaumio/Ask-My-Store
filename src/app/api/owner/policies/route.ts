import { NextResponse } from "next/server";
import { z } from "zod";
import { sql, toVectorLiteral } from "@/lib/db";
import { embedDocuments } from "@/lib/ai";
import { MAX_POLICIES_PER_SHOP, OwnerPolicySchema } from "@/lib/schemas";
import { fail, ownerRoute } from "@/lib/owners";

export const runtime = "nodejs";
export const maxDuration = 60;

/** GET /api/owner/policies */
export const GET = ownerRoute(async (_req, shop) => {
  const policies = await sql`
    SELECT id, kind, title, content FROM policies
    WHERE tenant_id = ${shop.tenant_id} ORDER BY lower(title)
  `;
  return NextResponse.json({ policies });
});

/** POST /api/owner/policies: add a section, or change one when an id is given. */
export const POST = ownerRoute(async (req, shop) => {
  const parsed = OwnerPolicySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(400, parsed.error.issues[0].message);
  const { id, kind, title, content } = parsed.data;

  // Titles are unique within a shop because /api/ingest replaces by title.
  const others = await sql<{ title: string }[]>`
    SELECT title FROM policies WHERE tenant_id = ${shop.tenant_id} AND id IS DISTINCT FROM ${id ?? null}::uuid
  `;
  if (others.some((o) => o.title === title)) return fail(409, `You already have a section called "${title}".`);
  if (!id && others.length >= MAX_POLICIES_PER_SHOP) return fail(409, `You can have up to ${MAX_POLICIES_PER_SHOP} sections.`);

  let vector: string;
  try {
    const [embedding] = await embedDocuments([{ title, text: content }]);
    vector = toVectorLiteral(embedding);
  } catch (err) {
    console.error("policy embedding failed:", err instanceof Error ? err.message : err);
    return fail(503, "The assistant is busy right now, so this wasn't saved. Please try again in a minute.");
  }

  const [saved] = id
    ? await sql`
        UPDATE policies SET kind = ${kind}, title = ${title}, content = ${content},
               embedding = ${vector}::vector, updated_at = now()
        WHERE id = ${id} AND tenant_id = ${shop.tenant_id}
        RETURNING id, kind, title, content`
    : await sql`
        INSERT INTO policies (tenant_id, kind, title, content, embedding)
        VALUES (${shop.tenant_id}, ${kind}, ${title}, ${content}, ${vector}::vector)
        RETURNING id, kind, title, content`;
  if (!saved) return fail(404, "That section no longer exists.");
  return NextResponse.json({ policy: saved });
});

/** DELETE /api/owner/policies {"id": "..."} */
export const DELETE = ownerRoute(async (req, shop) => {
  const parsed = z.object({ id: z.string().uuid() }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(400, "Nothing to delete was given.");
  await sql`DELETE FROM policies WHERE id = ${parsed.data.id} AND tenant_id = ${shop.tenant_id}`;
  return NextResponse.json({ ok: true });
});
