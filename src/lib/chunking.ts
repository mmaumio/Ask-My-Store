import { createHash } from "crypto";

export type IncomingProduct = {
  external_id: string;
  title: string;
  description?: string;
  url?: string;
  image_url?: string;
  price?: number;
  currency?: string;
  in_stock?: boolean;
  tags?: string[];
  metadata?: Record<string, unknown>;
};

/**
 * Ask My Store deliberately uses ONE chunk per product. Product records are
 * short and self-contained; splitting them fragments the price away from the
 * title and wrecks answer grounding. One dense passage per product keeps the
 * retrieval unit equal to the recommendation unit.
 */
export function productToChunk(p: IncomingProduct): string {
  const lines: string[] = [];
  lines.push(`Product: ${p.title}`);

  if (p.description) {
    lines.push(`Description: ${stripHtml(p.description).slice(0, 4000)}`);
  }
  if (typeof p.price === "number") {
    lines.push(`Price: ${p.price.toFixed(2)} ${p.currency ?? "GBP"}`);
  }
  lines.push(`Availability: ${p.in_stock === false ? "out of stock" : "in stock"}`);

  if (p.tags?.length) {
    lines.push(`Tags: ${p.tags.join(", ")}`);
  }
  if (p.metadata && Object.keys(p.metadata).length) {
    const facts = Object.entries(p.metadata)
      .filter(([, v]) => ["string", "number", "boolean"].includes(typeof v))
      .map(([k, v]) => `${k}: ${v}`)
      .join("; ");
    if (facts) lines.push(`Details: ${facts}`);
  }
  return lines.join("\n");
}

/**
 * Stable hash of everything that affects the embedding or the answer.
 * If the hash matches the stored row, ingest skips the embedding call,
 * which is what keeps re-syncing a 5,000 product catalogue cheap.
 */
export function contentHash(p: IncomingProduct): string {
  const canonical = JSON.stringify({
    t: p.title,
    d: p.description ?? "",
    u: p.url ?? "",
    i: p.image_url ?? "",
    p: p.price ?? null,
    c: p.currency ?? "GBP",
    s: p.in_stock !== false,
    g: [...(p.tags ?? [])].sort(),
    m: p.metadata ?? {},
  });
  return createHash("sha256").update(canonical).digest("hex");
}

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}
