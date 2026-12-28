import { google } from "@ai-sdk/google";
import { embedMany, streamText } from "ai";
import type { RetrievedChunk, RetrievedPolicy } from "./retrieval";

// 1536 dims, matching the vector(1536) columns in db/migrations. Vectors from
// different embedding models can't be compared, so changing this model means
// re-embedding every product and policy.
const EMBEDDING_MODEL = google.embedding("gemini-embedding-2", { outputDimensionality: 1536 });
const EMBEDDING_BATCH = 100; // Gemini's limit per batch request
const ANSWER_MODEL = google("gemini-3.5-flash-lite");

/** One earlier question and answer from the same chat. */
export type ChatTurn = { question: string; answer: string };

export type EmbeddingDocument = { title: string; text: string };

/** Embed search texts in one request. The prefixes are how this model tells questions from documents. */
export async function embedQueries(questions: string[]): Promise<number[][]> {
  const { embeddings } = await embedMany({
    model: EMBEDDING_MODEL,
    values: questions.map((q) => `task: search result | query: ${q}`),
  });
  return embeddings;
}

/** Embed products or policies for storage. */
export async function embedDocuments(
  docs: EmbeddingDocument[],
  options: { maxRetries?: number } = {}
): Promise<number[][]> {
  const values = docs.map((d) => `title: ${d.title} | text: ${d.text}`);
  const all: number[][] = [];
  for (let i = 0; i < values.length; i += EMBEDDING_BATCH) {
    const { embeddings } = await embedMany({
      model: EMBEDDING_MODEL,
      values: values.slice(i, i + EMBEDDING_BATCH),
      maxRetries: options.maxRetries,
    });
    all.push(...embeddings);
  }
  return all;
}

/**
 * Grounded, streamed answer. The system prompt is the whole product here:
 * the model may ONLY use the retrieved context, must cite prices exactly as
 * given, and must say so when the catalogue has no answer. That is what
 * separates a shop assistant from a hallucination machine.
 */
export function streamGroundedAnswer(opts: {
  storeName: string;
  question: string;
  history: ChatTurn[];
  products: RetrievedChunk[];
  policies: RetrievedPolicy[];
}) {
  const productContext = opts.products
    .map((p, i) => `[P${i + 1}] ${p.content}\nURL: ${p.url ?? "n/a"}`)
    .join("\n\n");

  const policyContext = opts.policies
    .map((p, i) => `[S${i + 1}] ${p.title} (${p.kind})\n${p.content}`)
    .join("\n\n");

  return streamText({
    model: ANSWER_MODEL,
    system: [
      `You are the shopping assistant for "${opts.storeName}".`,
      `Answer ONLY from the context below. Never invent products, prices, stock levels, or policies.`,
      `Start every reply with one line listing the products to show as cards, such as "CARDS: P1, P3", or "CARDS: none". Then write the answer on the next line.`,
      `List only products that your answer recommends or is about, including one that is out of stock, and that meet every limit the shopper gave, such as type, price or size. Leave out loosely related products.`,
      `Rules:`,
      `- Quote prices and currency exactly as they appear in the context.`,
      `- If a product is out of stock, say so. Suggest an in-stock alternative only if it is the same kind of product.`,
      `- If the context does not answer the question, say you could not find it in the catalogue and suggest contacting the store. Do not guess.`,
      `- Recommend at most 3 products. Refer to them by name, not by their [P#] labels.`,
      `- Earlier turns of the chat tell you what the shopper means by words like "it" or "the cheaper one". Take facts from the context below, not from earlier turns.`,
      `- If the context does not mention a detail, such as a colour, say the listing does not mention it.`,
      `- Write plain text without Markdown.`,
      `- Be concise and friendly: 2 to 5 sentences unless comparing products.`,
      ``,
      `PRODUCT CONTEXT:`,
      productContext || "(no matching products)",
      ``,
      `STORE INFORMATION:`,
      policyContext || "(no matching store information)",
    ].join("\n"),
    prompt: withHistory(opts.question, opts.history),
    // The model's thinking counts towards this cap, so leave room beyond the
    // short answer itself.
    maxTokens: 4000,
    // Google recommends the default of 1 for Gemini 3 models, and the AI SDK
    // sends 0 when it is left out.
    temperature: 1,
  });
}

/**
 * Earlier turns go in as a transcript, not as chat messages: they no longer
 * have their CARDS line, and the model would copy that and leave it out.
 */
function withHistory(question: string, history: ChatTurn[]): string {
  if (!history.length) return question;
  return [
    `Earlier in this chat:`,
    ...history.map((t) => `Shopper: ${t.question}\nAssistant: ${t.answer}`),
    ``,
    `The shopper now asks: ${question}`,
  ].join("\n");
}
