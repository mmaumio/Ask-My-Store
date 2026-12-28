import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db";
import { tenantFromPublicKey } from "@/lib/tenants";
import { retrieve, type RetrievedChunk } from "@/lib/retrieval";
import { streamGroundedAnswer } from "@/lib/ai";
import { createReplyParser, productsNamedIn } from "@/lib/cards";
import { inPriceRange, priceRangeFromText } from "@/lib/price";
import { withDemoLinks } from "@/lib/demo";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_HISTORY_TURNS = 4;

const BodySchema = z.object({
  question: z.string().min(1).max(500),
  filters: z
    .object({
      minPrice: z.number().nonnegative().optional(),
      maxPrice: z.number().nonnegative().optional(),
      inStockOnly: z.boolean().optional(),
    })
    .optional(),
  // Earlier turns of this chat, oldest first, so follow-up questions work.
  // The server keeps no chat state; the widget sends this with each question.
  history: z
    .array(
      z.object({
        question: z.string().min(1).max(500),
        answer: z.string().min(1).transform((s) => s.slice(0, 2000)),
      })
    )
    .max(20)
    .transform((turns) => turns.slice(-MAX_HISTORY_TURNS))
    .optional(),
  // Products on the cards the shopper saw last.
  shown_product_ids: z.array(z.string().uuid()).max(6).optional(),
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
 *   {"type":"sources","products":[...]}   -> product cards that fit the answer
 *   {"type":"token","text":"..."}         -> append to the answer
 *   {"type":"done"}
 * Sources come once, normally before the first token.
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
  const { question, filters, history = [], shown_product_ids } = parsed.data;

  const asked = priceRangeFromText(question);
  const found = await retrieve(tenant.id, question, {
    filters,
    asked,
    history,
    shownProductIds: shown_product_ids,
  });
  const origin = new URL(req.url).origin;
  const products = found.products.map((p) => withDemoLinks(p, origin));

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (payload: unknown) =>
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));

      let answer = "";
      let cards: RetrievedChunk[] = [];
      let cardsSent = false;

      const sendCards = (chosen: RetrievedChunk[]) => {
        cards = chosen.filter((p) => inPriceRange(p.price, asked));
        cardsSent = true;
        send({
          type: "sources",
          products: cards.map((p) => ({
            id: p.product_id,
            title: p.title,
            url: p.url,
            image_url: p.image_url,
            price: p.price,
            currency: p.currency,
            in_stock: p.in_stock,
          })),
        });
      };

      const emit = (part: { cards?: number[] | null; text: string }) => {
        if (part.cards) sendCards(part.cards.flatMap((i) => products[i] ?? []));
        if (part.text) {
          answer += part.text;
          send({ type: "token", text: part.text });
        }
      };

      try {
        const result = streamGroundedAnswer({
          storeName: tenant.name,
          question,
          history,
          products,
          policies: found.policies,
        });
        const reply = createReplyParser();

        // textStream silently drops model errors, so read fullStream instead.
        let finishReason = "unknown";
        for await (const part of result.fullStream) {
          if (part.type === "error") throw part.error;
          if (part.type === "text-delta") emit(reply.push(part.textDelta));
          if (part.type === "finish") finishReason = part.finishReason;
        }
        emit(reply.end());
        // Anything but a normal stop means the answer was refused or cut short.
        if (finishReason !== "stop") {
          throw new Error(`Answer ended early (finish reason: ${finishReason})`);
        }
        if (!answer) throw new Error("The model returned no answer text");
        if (!cardsSent) sendCards(productsNamedIn(answer, products));
        send({ type: "done" });

        const shownIds = cards.map((p) => p.product_id);
        await sql`
          INSERT INTO query_logs (tenant_id, question, answer, matched_product_ids, latency_ms)
          VALUES (${tenant.id}, ${question}, ${answer}, ${shownIds}, ${Date.now() - started})
        `.catch(() => {}); // logging must never break the answer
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
