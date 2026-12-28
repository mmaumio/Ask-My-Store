import { google } from "@ai-sdk/google";
import { embed, embedMany, streamText } from "ai";
import type { RetrievedChunk, RetrievedPolicy } from "./retrieval";

// 1536 dims, matching the vector(1536) columns in db/migrations. Vectors from
// different embedding models can't be compared, so changing this model means
// re-embedding every product and policy.
const EMBEDDING_MODEL = google.embedding("gemini-embedding-2", { outputDimensionality: 1536 });
const EMBEDDING_BATCH = 100; // Gemini's limit per batch request
const ANSWER_MODEL = google("gemini-3.5-flash-lite");

export type EmbeddingDocument = { title: string; text: string };

/** Embed a shopper's question. The prefixes are how this model tells questions from documents. */
export async function embedQuery(question: string): Promise<number[]> {
  const { embedding } = await embed({
    model: EMBEDDING_MODEL,
    value: `task: search result | query: ${question}`,
  });
  return embedding;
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
  products: RetrievedChunk[];
  policies: RetrievedPolicy[];
  onFinish?: (fullText: string) => void | Promise<void>;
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
      `Rules:`,
      `- Quote prices and currency exactly as they appear in the context.`,
      `- If a product is out of stock, say so and suggest an in-stock alternative from the context if one fits.`,
      `- If the context does not answer the question, say you could not find it in the catalogue and suggest contacting the store. Do not guess.`,
      `- Recommend at most 3 products. Refer to them by name, not by their [P#] labels.`,
      `- Be concise and friendly: 2 to 5 sentences unless comparing products.`,
      ``,
      `PRODUCT CONTEXT:`,
      productContext || "(no matching products)",
      ``,
      `STORE INFORMATION:`,
      policyContext || "(no matching store information)",
    ].join("\n"),
    prompt: opts.question,
    // The model's thinking counts towards this cap, so leave room beyond the
    // short answer itself.
    maxTokens: 4000,
    // Google recommends the default of 1 for Gemini 3 models, and the AI SDK
    // sends 0 when it is left out.
    temperature: 1,
    onFinish: async ({ text }) => {
      await opts.onFinish?.(text);
    },
  });
}
