/**
 * The demo shop behind /demo. The key is a public one: it can only ask
 * questions, and it ships in the page like any merchant's would. Set
 * DEMO_PUBLIC_KEY to use a shop you seeded yourself.
 */
export const DEMO_PUBLIC_KEY =
  process.env.DEMO_PUBLIC_KEY ||
  "ams_pk_9b435c2eb222e621e3e48d6118f4e1380d7e3081d4b1e7b0";

const DEMO_HOST = "demo.example.com";

/** "https://any.shop/products/blue-tee" -> "blue-tee" */
export function slugFromUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).pathname.split("/").filter(Boolean).pop() ?? null;
  } catch {
    return null;
  }
}

/**
 * The seeded products link to demo.example.com, a reserved host that no real
 * shop can use. Point those links and their pictures at the /demo storefront.
 */
export function withDemoLinks<T extends { url: string | null; image_url: string | null }>(
  product: T,
  origin: string
): T {
  if (!product.url?.startsWith(`https://${DEMO_HOST}/`)) return product;
  const slug = slugFromUrl(product.url);
  if (!slug) return product;
  return {
    ...product,
    url: `${origin}/demo/products/${slug}`,
    image_url: `${origin}/demo/${slug}.svg`,
  };
}
