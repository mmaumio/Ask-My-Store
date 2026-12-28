import { cache } from "react";
import { sql } from "./db";
import { DEMO_PUBLIC_KEY, slugFromUrl, withDemoLinks } from "./demo";

export type DemoProduct = {
  id: string;
  external_id: string;
  title: string;
  description: string;
  url: string | null;
  image_url: string | null;
  price: string | null;
  currency: string;
  in_stock: boolean;
  metadata: Record<string, unknown>;
  slug: string;
};

export type DemoPolicy = { id: string; title: string; content: string };

export type DemoStore = { name: string; products: DemoProduct[]; policies: DemoPolicy[] };

/**
 * The storefront reads the same rows the assistant answers from, so the page
 * and the chat can't disagree on a price. Returns null if the shop isn't seeded.
 */
export const getDemoStore = cache(async (): Promise<DemoStore | null> => {
  const [tenant] = await sql<{ id: string; name: string }[]>`
    SELECT id, name FROM tenants WHERE public_key = ${DEMO_PUBLIC_KEY} LIMIT 1
  `;
  if (!tenant) return null;

  const [products, policies] = await Promise.all([
    sql<Omit<DemoProduct, "slug">[]>`
      SELECT id, external_id, title, description, url, image_url,
             price::text, currency, in_stock, metadata
      FROM products
      WHERE tenant_id = ${tenant.id}
      ORDER BY external_id
      LIMIT 48
    `,
    sql<DemoPolicy[]>`
      SELECT id, title, content FROM policies WHERE tenant_id = ${tenant.id} ORDER BY title LIMIT 6
    `,
  ]);

  return {
    name: tenant.name,
    products: products.map((p) => ({
      ...withDemoLinks(p, ""),
      slug: slugFromUrl(p.url) ?? p.external_id,
    })),
    policies: [...policies],
  };
});

export function formatPrice(price: string | null, currency: string): string {
  if (price === null) return "";
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency,
    minimumFractionDigits: Number(price) % 1 ? 2 : 0,
  }).format(Number(price));
}

const UNITS: Record<string, string> = { g: "g", kg: "kg", mm: "mm", l: "L", c: "°C" };

/** { packed_weight_kg: 2.1 } -> [["Packed weight", "2.1 kg"]] */
export function specs(metadata: Record<string, unknown>): [string, string][] {
  return Object.entries(metadata)
    .filter(([, v]) => ["string", "number", "boolean"].includes(typeof v))
    .map(([key, value]) => {
      const words = key.split("_");
      const unit = typeof value === "number" && words.length > 1 ? UNITS[words[words.length - 1]] : undefined;
      if (unit) words.pop();
      const label = words.join(" ");
      const shown = typeof value === "boolean" ? (value ? "Yes" : "No") : `${value}${unit ? ` ${unit}` : ""}`;
      return [label.charAt(0).toUpperCase() + label.slice(1), shown];
    });
}
