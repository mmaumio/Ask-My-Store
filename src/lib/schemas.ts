import { z } from "zod";

/** Postgres can't store null characters or half of an emoji, so drop them. */
const text = (max: number) =>
  z.string().transform((s) => s.replace(/\0/g, "").toWellFormed().trim().slice(0, max).toWellFormed());

/** Web links only: these end up as links and images in the widget. */
const webUrl = z
  .string()
  .max(2000)
  .url()
  .refine((u) => /^https?:\/\//i.test(u), "Must start with http:// or https://");

/** A product as sent by the dashboard. Shared by the browser and the server. */
export const OwnerProductSchema = z.object({
  external_id: text(200).pipe(z.string().min(1)),
  title: text(300).pipe(z.string().min(1)),
  description: text(4000).optional(),
  url: webUrl.optional(),
  image_url: webUrl.optional(),
  price: z.number().nonnegative().lt(1e10).optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  in_stock: z.boolean().optional(),
  tags: z.array(text(100)).max(50).optional(),
  metadata: z.record(z.union([text(500), z.number(), z.boolean()])).optional(),
});

export type OwnerProduct = z.infer<typeof OwnerProductSchema>;

export const POLICY_KINDS = ["shipping", "returns", "sizing", "faq", "other"] as const;

export const OwnerPolicySchema = z.object({
  id: z.string().uuid().optional(),
  kind: z.enum(POLICY_KINDS),
  title: text(200).pipe(z.string().min(1, "Give this a title")),
  content: z
    .string()
    .max(8000, "Keep each section under 8,000 characters. You can split it into two.")
    .pipe(text(8000))
    .pipe(z.string().min(1, "Write or paste the details")),
});

export const ShopSchema = z.object({
  name: text(100).pipe(z.string().min(1, "Enter your shop's name")),
  website: z
    .string()
    .trim()
    .max(300)
    .transform((s) => (s && !/^https?:\/\//i.test(s) ? `https://${s}` : s).replace(/\/+$/, ""))
    .refine((s) => !s || (URL.canParse(s) && new URL(s).hostname.includes(".")), "That website address doesn't look right"),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Use a three-letter currency code, such as GBP"),
});

export const MAX_PRODUCTS_PER_SHOP = 2000;
export const MAX_POLICIES_PER_SHOP = 50;
/** Products per upload request, so each request stays small and quick. */
export const UPLOAD_BATCH = 200;
