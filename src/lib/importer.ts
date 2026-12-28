import { OwnerProductSchema, type OwnerProduct } from "./schemas";

/**
 * Turns a spreadsheet into products. Knows the product exports of Shopify and
 * WooCommerce, where one product can take up several rows, and handles any
 * other spreadsheet through a column mapping the owner can correct.
 * Runs in the browser and has no dependencies on it, so it can be tested.
 */

export type FileFormat = "shopify" | "woocommerce" | "spreadsheet";
export type Shop = { website: string; currency: string };

export const FIELDS = [
  { key: "title", label: "Product name", required: true },
  { key: "description", label: "Description" },
  { key: "price", label: "Price" },
  { key: "in_stock", label: "In stock" },
  { key: "url", label: "Product page link" },
  { key: "image_url", label: "Image link" },
  { key: "tags", label: "Tags or category" },
  { key: "currency", label: "Currency" },
  { key: "external_id", label: "Product ID or SKU" },
] as const;
export type FieldKey = (typeof FIELDS)[number]["key"];

/** Which column (by position) fills each field, plus extra columns shoppers may be told about. */
export type Mapping = Partial<Record<FieldKey, number>> & { extras: number[] };

export type ImportResult = {
  products: OwnerProduct[];
  /** Products left out, grouped by the reason. */
  skipped: { reason: string; titles: string[] }[];
  /** Things the owner should check before uploading. */
  warnings: string[];
};

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const SYNONYMS: Record<FieldKey, string[]> = {
  title: ["title", "name", "product name", "product title", "product", "item", "item name"],
  description: ["description", "product description", "about", "details", "body html", "body", "long description", "short description"],
  price: ["price", "regular price", "sale price", "unit price", "retail price", "variant price", "price gbp", "price usd", "price eur", "price bdt"],
  in_stock: ["in stock", "stock", "stock status", "availability", "available", "quantity", "qty", "stock quantity", "inventory", "inventory quantity"],
  url: ["url", "link", "product url", "product link", "permalink", "page", "web page", "product page"],
  image_url: ["image url", "image", "image link", "image src", "images", "photo", "picture", "product image", "product image url"],
  tags: ["tags", "tag", "category", "categories", "type", "product type", "collection"],
  currency: ["currency", "currency code"],
  external_id: ["id", "product id", "sku", "external id", "item id", "handle", "code", "product code"],
};

export function detectFormat(headers: string[]): FileFormat {
  const h = new Set(headers.map(norm));
  const has = (...names: string[]) => names.some((n) => h.has(n));
  if (has("handle", "url handle") && has("title") && has("variant price", "option1 value", "option1 name")) return "shopify";
  if (has("name") && has("regular price") && has("type") && has("in stock", "stock", "parent")) return "woocommerce";
  return "spreadsheet";
}

export function guessMapping(headers: string[]): Mapping {
  const names = headers.map(norm);
  const used = new Set<number>();
  const mapping: Mapping = { extras: [] };
  for (const { key } of FIELDS) {
    const at = SYNONYMS[key].map((s) => names.findIndex((n, i) => n === s && !used.has(i))).find((i) => i >= 0);
    if (at !== undefined) {
      mapping[key] = at;
      used.add(at);
    }
  }
  return mapping;
}

/* ---------- reading cells ---------- */

/** "£1,299.00", "1.299,00 €", "19,99" and "1299" to a number. */
export function parsePrice(raw: string): number | undefined {
  let s = raw.replace(/[^\d.,-]/g, "").replace(/^[.,]+|[.,-]+$/g, "");
  if (!/\d/.test(s) || s.startsWith("-") || s.includes("-")) return undefined;
  const comma = s.lastIndexOf(",");
  const dot = s.lastIndexOf(".");
  if (comma >= 0 && dot >= 0) {
    s = comma > dot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (comma >= 0) {
    // One comma followed by one or two digits is a decimal comma.
    s = /^\d+,\d{1,2}$/.test(s) ? s.replace(",", ".") : s.replace(/,/g, "");
  } else if (s.indexOf(".") !== dot) {
    s = s.replace(/\./g, "");
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

/** undefined means the cell is empty or can't be understood. */
export function parseStock(raw: string): boolean | undefined {
  const s = norm(raw);
  if (!s) return undefined;
  if (/^-?[\d.,\s]+$/.test(raw.trim())) return Number(raw.replace(/[,\s]/g, "")) > 0;
  if (/^(no|n|false|none|out|out of stock|outofstock|sold out|soldout|unavailable|discontinued|not available)$/.test(s)) return false;
  if (/^(yes|y|true|in|in stock|instock|available|low stock|backorder|onbackorder|on backorder|pre order|preorder)$/.test(s)) return true;
  return undefined;
}

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", pound: "£", euro: "€", ndash: "-", mdash: "-",
  rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', hellip: "...", bull: "-", deg: "°", times: "x", trade: "™", reg: "®", copy: "©",
};

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<(br|\/p|\/div|\/h[1-6]|\/tr|\/ul|\/ol)\b[^>]*>/gi, "\n")
    .replace(/<\/?[a-z!][^>]*>/gi, " ")
    .replace(/&(#x?[\da-f]+|\w+);/gi, (whole, name: string) => {
      if (name[0] !== "#") return ENTITIES[name.toLowerCase()] ?? whole;
      const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
    })
    .replace(/[^\S\n]+/g, " ")
    .replace(/ *\n[\s]*/g, "\n")
    .trim();
}

const webLink = (raw: string): string | undefined => {
  const s = raw.trim();
  const withScheme = s.startsWith("//") ? `https:${s}` : /^www\./i.test(s) ? `https://${s}` : s;
  return /^https?:\/\//i.test(withScheme) && URL.canParse(withScheme) ? withScheme : undefined;
};

/** Split a list on commas, except commas escaped as "\," in WooCommerce exports. */
const list = (raw: string, separator = /(?<!\\)[,;|]/) =>
  raw.split(separator).map((t) => t.replace(/\\,/g, ",").trim()).filter(Boolean);

const unique = <T>(items: T[]): T[] => Array.from(new Set(items));

function priceFacts(prices: number[], currency: string): Record<string, string> {
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  return high > low ? { "Price range": `${low.toFixed(2)} to ${high.toFixed(2)} ${currency}, depending on the option` } : {};
}

/* ---------- collecting results ---------- */

type Draft = Omit<OwnerProduct, "external_id" | "title"> & { external_id: string; title: string };

class Collector {
  private products = new Map<string, OwnerProduct>();
  private skipped = new Map<string, string[]>();
  private repeated: string[] = [];
  warnings: string[] = [];

  skip(reason: string, title: string) {
    this.skipped.set(reason, [...(this.skipped.get(reason) ?? []), title || "(no name)"]);
  }

  add(draft: Draft) {
    const parsed = OwnerProductSchema.safeParse(draft);
    if (!parsed.success) return this.skip("Some details couldn't be read", draft.title);
    if (this.products.has(parsed.data.external_id)) this.repeated.push(parsed.data.title);
    this.products.set(parsed.data.external_id, parsed.data);
  }

  finish(): ImportResult {
    const products = Array.from(this.products.values());
    const noPrice = products.filter((p) => p.price === undefined).length;
    if (noPrice) this.warnings.push(`${noPrice} of ${products.length} products have no price, so the assistant can't quote one.`);
    if (this.repeated.length) {
      this.warnings.push(`${this.repeated.length} rows repeat a product ID. Only the last row for each is kept.`);
    }
    return {
      products,
      skipped: Array.from(this.skipped, ([reason, titles]) => ({ reason, titles })),
      warnings: this.warnings,
    };
  }
}

/** Look up a cell by any of its header names, ignoring case and punctuation. */
function reader(headers: string[]) {
  const at = new Map<string, number>();
  headers.map(norm).forEach((h, i) => h && !at.has(h) && at.set(h, i));
  return {
    has: (...names: string[]) => names.some((n) => at.has(n)),
    get: (row: string[], ...names: string[]) => {
      for (const n of names) {
        const i = at.get(n);
        if (i !== undefined) return (row[i] ?? "").trim();
      }
      return "";
    },
  };
}

/* ---------- Shopify ---------- */

function readShopify(headers: string[], rows: string[][], shop: Shop): ImportResult {
  const { has, get } = reader(headers);
  const out = new Collector();
  const groups = new Map<string, string[][]>();
  for (const row of rows) {
    const handle = get(row, "handle", "url handle");
    if (handle) groups.set(handle, [...(groups.get(handle) ?? []), row]);
  }

  const hasQuantity = has("variant inventory qty", "inventory quantity");
  let unknownStock = 0;

  for (const [handle, group] of Array.from(groups)) {
    const main = group.find((r) => get(r, "title")) ?? group[0];
    const title = get(main, "title");
    if (!title) {
      out.skip("No product name", handle);
      continue;
    }
    const status = get(main, "status").toLowerCase();
    if ((status && status !== "active") || /^false$/i.test(get(main, "published", "published on online store"))) {
      out.skip("Draft, archived or hidden in Shopify", title);
      continue;
    }

    // Extra rows that only carry another image have no price.
    const variants = group.filter((r) => get(r, "variant price", "price"));
    const prices = variants.map((r) => parsePrice(get(r, "variant price", "price"))).filter((p): p is number => p !== undefined);
    const optionNames = [1, 2, 3].map((n) => get(main, `option${n} name`));
    const optionValues = (r: string[]) => [1, 2, 3].map((n) => get(r, `option${n} value`));

    const available = (r: string[]) => {
      const tracked = get(r, "variant inventory tracker", "inventory tracker") !== "";
      const keepsSelling = /^(continue|true)$/i.test(
        get(r, "variant inventory policy", "continue selling when out of stock")
      );
      return !tracked || keepsSelling || !hasQuantity || Number(get(r, "variant inventory qty", "inventory quantity") || 0) > 0;
    };
    if (!hasQuantity && variants.some((r) => get(r, "variant inventory tracker", "inventory tracker"))) unknownStock++;

    const metadata: Record<string, string> = {};
    if (get(main, "vendor")) metadata.Brand = get(main, "vendor");
    if (get(main, "type")) metadata.Type = get(main, "type");
    optionNames.forEach((name, i) => {
      const values = unique(group.map((r) => optionValues(r)[i]).filter((v) => v && v !== "Default Title"));
      if (values.length) metadata[name && name !== "Title" ? name : "Options"] = values.join(", ").slice(0, 500);
    });
    if (prices.length) Object.assign(metadata, priceFacts(prices, shop.currency));
    const soldOut = variants.filter((r) => !available(r));
    if (soldOut.length && soldOut.length < variants.length) {
      metadata["Sold out options"] = soldOut
        .map((r) => optionValues(r).filter(Boolean).join(" / "))
        .join(", ")
        .slice(0, 500);
    }

    out.add({
      external_id: handle,
      title,
      description: htmlToText(get(main, "body html", "description")) || undefined,
      url: shop.website ? `${shop.website}/products/${encodeURIComponent(handle)}` : undefined,
      image_url: webLink(group.map((r) => get(r, "image src", "product image url")).find(Boolean) ?? ""),
      price: prices.length ? Math.min(...prices) : undefined,
      currency: shop.currency,
      in_stock: variants.length === 0 || variants.some(available),
      tags: list(get(main, "tags")).slice(0, 50),
      metadata,
    });
  }

  if (unknownStock) {
    out.warnings.push("This file has no stock quantities, so every product is marked as in stock.");
  }
  if (!shop.website) out.warnings.push("Add your website address in Shop details so products link to your shop.");
  return out.finish();
}

/* ---------- WooCommerce ---------- */

function readWoo(headers: string[], rows: string[][], shop: Shop, today: Date): ImportResult {
  const { has, get } = reader(headers);
  const out = new Collector();
  const types = (r: string[]) => list(get(r, "type").toLowerCase());
  const isLive = (r: string[]) => !has("published") || /^(1|true)$/i.test(get(r, "published"));
  const stock = (r: string[]) => parseStock(get(r, "in stock"));

  const price = (r: string[]) => {
    const starts = Date.parse(get(r, "date sale price starts"));
    const ends = Date.parse(get(r, "date sale price ends"));
    const onSale = !(starts > today.getTime()) && !(ends + 86_400_000 < today.getTime());
    return (onSale ? parsePrice(get(r, "sale price")) : undefined) ?? parsePrice(get(r, "regular price"));
  };

  // Variations point at their parent as "id:44" or by its SKU.
  const children = new Map<string, string[][]>();
  for (const row of rows) {
    const parent = get(row, "parent");
    if (types(row).includes("variation") && parent && isLive(row)) {
      children.set(parent, [...(children.get(parent) ?? []), row]);
    }
  }

  // The exporter writes line breaks as "\n" and guards leading symbols with an apostrophe.
  const body = (r: string[], name: string) => htmlToText(get(r, name).replace(/\\n/g, "\n").replace(/^'(?=[=+\-@])/, ""));

  for (const row of rows) {
    if (types(row).includes("variation")) continue;
    const id = get(row, "id");
    const sku = get(row, "sku");
    const title = htmlToText(get(row, "name"));
    if (!title) {
      if (row.some((c) => c.trim())) out.skip("No product name", id || sku);
      continue;
    }
    if (!isLive(row) || get(row, "visibility in catalog").toLowerCase() === "hidden") {
      out.skip("Draft, private or hidden in WooCommerce", title);
      continue;
    }

    const variations = [...(id ? children.get(`id:${id}`) ?? [] : []), ...(sku ? children.get(sku) ?? [] : [])];
    const sellable = variations.length ? variations : [row];
    const prices = sellable.map(price).filter((p): p is number => p !== undefined);

    const metadata: Record<string, string> = {};
    for (let n = 1; has(`attribute ${n} name`); n++) {
      const name = get(row, `attribute ${n} name`);
      const values = list(get(row, `attribute ${n} value s`));
      // "Visible" is off for attributes the shop keeps to itself.
      const isPrivate = get(row, `attribute ${n} visible`) === "0" && variations.length === 0;
      if (name && values.length && !isPrivate) metadata[name] = values.join(", ").slice(0, 500);
    }
    if (prices.length) Object.assign(metadata, priceFacts(prices, shop.currency));

    const link = webLink(get(row, "external url"));
    out.add({
      external_id: id || sku || slug(title),
      title,
      description: [body(row, "short description"), body(row, "description")].filter(Boolean).join("\n") || undefined,
      // WordPress redirects this address to the product's real page.
      url: shop.website && id ? `${shop.website}/?post_type=product&p=${encodeURIComponent(id)}` : link,
      image_url: webLink(list(get(row, "images"), /,\s*(?=https?:)/)[0] ?? ""),
      price: prices.length ? Math.min(...prices) : undefined,
      currency: shop.currency,
      in_stock: sellable.some((r) => stock(r) !== false),
      tags: unique([...list(get(row, "categories")).flatMap((c) => c.split(">").map((x) => x.trim())), ...list(get(row, "tags"))]).slice(0, 50),
      metadata,
    });
  }

  if (!shop.website) out.warnings.push("Add your website address in Shop details so products link to your shop.");
  return out.finish();
}

/* ---------- any other spreadsheet ---------- */

const slug = (s: string) => norm(s).replace(/ /g, "-").slice(0, 200);

function readSpreadsheet(headers: string[], rows: string[][], shop: Shop, mapping: Mapping): ImportResult {
  const out = new Collector();
  if (mapping.title === undefined) return { products: [], skipped: [], warnings: ["Choose the column that holds the product name."] };
  const cell = (row: string[], key: FieldKey) => {
    const i = mapping[key];
    return i === undefined ? "" : (row[i] ?? "").trim();
  };
  const titleCount = new Map<string, number>();
  let oddStock = 0;

  for (const row of rows) {
    if (!row.some((c) => c.trim())) continue;
    const title = htmlToText(cell(row, "title"));
    if (!title) {
      out.skip("No product name", cell(row, "external_id"));
      continue;
    }
    // Without an ID column, the name identifies the product on the next upload.
    let id = cell(row, "external_id");
    if (!id) {
      const base = slug(title) || title;
      const n = (titleCount.get(base) ?? 0) + 1;
      titleCount.set(base, n);
      id = n === 1 ? base : `${base}-${n}`;
    }
    const rawStock = cell(row, "in_stock");
    const inStock = parseStock(rawStock);
    if (rawStock && inStock === undefined) oddStock++;

    const metadata: Record<string, string> = {};
    for (const i of mapping.extras) if (row[i]?.trim()) metadata[headers[i]] = htmlToText(row[i]).slice(0, 500);

    const currency = cell(row, "currency").toUpperCase();
    out.add({
      external_id: id,
      title,
      description: htmlToText(cell(row, "description")) || undefined,
      url: webLink(cell(row, "url")),
      image_url: webLink(cell(row, "image_url")),
      price: parsePrice(cell(row, "price")),
      currency: /^[A-Z]{3}$/.test(currency) ? currency : shop.currency,
      in_stock: inStock ?? true,
      tags: list(cell(row, "tags")).slice(0, 50),
      metadata,
    });
  }
  if (mapping.in_stock === undefined) {
    out.warnings.push("There is no stock column, so every product is marked as in stock.");
  } else if (oddStock) {
    out.warnings.push(`${oddStock} rows have a stock value we couldn't read, so they are marked as in stock. Use Yes, No or a number.`);
  }
  return out.finish();
}

export function readProducts(opts: {
  format: FileFormat;
  headers: string[];
  rows: string[][];
  shop: Shop;
  mapping: Mapping;
  today?: Date;
}): ImportResult {
  const { format, headers, rows, shop, mapping } = opts;
  if (format === "shopify") return readShopify(headers, rows, shop);
  if (format === "woocommerce") return readWoo(headers, rows, shop, opts.today ?? new Date());
  return readSpreadsheet(headers, rows, shop, mapping);
}

/** Drop the empty rows some spreadsheets start with, and separate the header row. */
export function splitHeader(table: string[][]): { headers: string[]; rows: string[][] } {
  const first = table.findIndex((r) => r.filter((c) => c.trim()).length >= 2);
  const start = first >= 0 ? first : table.findIndex((r) => r.some((c) => c.trim()));
  if (start < 0) return { headers: [], rows: [] };
  return { headers: table[start].map((h) => h.replace(/^\uFEFF/, "").trim()), rows: table.slice(start + 1) };
}
