import { openai } from "@ai-sdk/openai";
import { anthropic } from "@ai-sdk/anthropic";
import { embed, embedMany, streamText } from "ai";
import type { RetrievedChunk, RetrievedPolicy } from "./retrieval";

const EMBEDDING_MODEL = openai.embedding("text-embedding-3-small"); // 1536 dims
const ANSWER_MODEL = anthropic("claude-haiku-5-5");

export async function embedText(text: string): Promise<number[]> {
  const { embedding } = await embed({ model: EMBEDDING_MODEL, value: text });
  return embedding;
}

export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const { embeddings } = await embedMany({ model: EMBEDDING_MODEL, values: texts });
  return embeddings;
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
    // Claude Haiku 5.5 rejects any temperature other than 1, and the AI SDK
    // sends 0 when it is left out.
    temperature: 1,
    onFinish: async ({ text }) => {
      await opts.onFinish?.(text);
    },
  });
}
