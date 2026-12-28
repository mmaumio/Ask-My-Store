import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db";
import { tenantFromPublicKey } from "@/lib/tenants";
import { retrieve } from "@/lib/retrieval";
import { streamGroundedAnswer } from "@/lib/ai";

export const runtime = "nodejs";
export const maxDuration = 60;

const BodySchema = z.object({
  question: z.string().min(1).max(500),
  filters: z
    .object({
      minPrice: z.number().nonnegative().optional(),
      maxPrice: z.number().nonnegative().optional(),
      inStockOnly: z.boolean().optional(),
    })
    .optional(),
});

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Public-Key, Authorization",
};

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

/**
 * POST /api/query  (public key)
 * Streams Server-Sent Events:
 *   event 1: {"type":"sources","products":[...]}   -> render product cards
 *   event n: {"type":"token","text":"..."}          -> append to the answer
 *   final:   {"type":"done"}
 */
export async function POST(req: Request) {
  const started = Date.now();

  const tenant = await tenantFromPublicKey(req);
  if (!tenant) {
    return NextResponse.json(
      { error: "Invalid or missing public key" },
      { status: 401, headers: CORS }
    );
  }

  const parsed = BodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid body", issues: parsed.error.issues },
      { status: 400, headers: CORS }
    );
  }
  const { question, filters } = parsed.data;

  const { products, policies } = await retrieve(tenant.id, question, filters);

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (payload: unknown) =>
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));

      // 1. Sources first so the widget can paint cards immediately.
      send({
        type: "sources",
        products: products.map((p) => ({
          id: p.product_id,
          title: p.title,
          url: p.url,
          image_url: p.image_url,
          price: p.price,
          currency: p.currency,
          in_stock: p.in_stock,
        })),
      });

      // 2. Grounded answer, token by token.
      try {
        const result = streamGroundedAnswer({
          storeName: tenant.name,
          question,
          products,
          policies,
          onFinish: async (fullText) => {
            await sql`
              INSERT INTO query_logs (tenant_id, question, answer, matched_product_ids, latency_ms)
              VALUES (
                ${tenant.id}, ${question}, ${fullText},
                ${products.map((p) => p.product_id)}, ${Date.now() - started}
              )
            `.catch(() => {}); // logging must never break the answer
          },
        });

        // textStream silently drops model errors, so read fullStream instead.
        let finishReason = "unknown";
        for await (const part of result.fullStream) {
          if (part.type === "error") throw part.error;
          if (part.type === "text-delta") send({ type: "token", text: part.textDelta });
          if (part.type === "finish") finishReason = part.finishReason;
        }
        // Anything but a normal stop means the answer was refused or cut short.
        if (finishReason !== "stop") {
          throw new Error(`Answer ended early (finish reason: ${finishReason})`);
        }
        send({ type: "done" });
      } catch (err) {
        send({ type: "error", message: "The assistant could not generate an answer. Please try again." });
        console.error("query stream error", err);
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      ...CORS,
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
