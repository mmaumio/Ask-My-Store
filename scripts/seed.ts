/**
 * Seed a demo tenant with a small outdoor-gear catalogue and store policies.
 * Requires DATABASE_URL and GOOGLE_GENERATIVE_AI_API_KEY.
 *
 *   npm run db:migrate
 *   npm run seed
 */
import { sql, toVectorLiteral } from "../src/lib/db";
import { generateKeys } from "../src/lib/tenants";
import { productToChunk, contentHash, type IncomingProduct } from "../src/lib/chunking";
import { embedDocuments } from "../src/lib/ai";

const DEMO_PRODUCTS: IncomingProduct[] = [
  {
    external_id: "sku-1001",
    title: "Ridgeline Waterproof Trail Shoe",
    description:
      "Lightweight waterproof trail running shoe with a Vibram outsole, breathable Gore-Tex membrane and 8mm drop. Ideal for muddy UK trails year round.",
    url: "https://demo.example.com/products/ridgeline-trail-shoe",
    image_url: "https://picsum.photos/seed/shoe1/400/300",
    price: 89.0,
    currency: "GBP",
    in_stock: true,
    tags: ["footwear", "trail", "waterproof", "running"],
    metadata: { weight_g: 310, drop_mm: 8, sizes: "6-13 UK" },
  },
  {
    external_id: "sku-1002",
    title: "Summit 2-Person Backpacking Tent",
    description:
      "Freestanding two-person tent, 2.1 kg packed, 3000mm hydrostatic head flysheet, two doors and two vestibules. Pitches in under five minutes.",
    url: "https://demo.example.com/products/summit-tent",
    image_url: "https://picsum.photos/seed/tent/400/300",
    price: 219.0,
    currency: "GBP",
    in_stock: true,
    tags: ["camping", "tent", "backpacking"],
    metadata: { capacity: 2, packed_weight_kg: 2.1 },
  },
  {
    external_id: "sku-1003",
    title: "Aurora 650 Down Sleeping Bag",
    description:
      "Three-season down sleeping bag with 650 fill power, comfort rating -2C, hydrophobic down treatment and a full-length two-way zip.",
    url: "https://demo.example.com/products/aurora-650",
    image_url: "https://picsum.photos/seed/bag/400/300",
    price: 165.0,
    currency: "GBP",
    in_stock: false,
    tags: ["camping", "sleeping-bag", "down"],
    metadata: { comfort_rating_c: -2, fill_power: 650 },
  },
  {
    external_id: "sku-1004",
    title: "Fell Runner Merino Base Layer",
    description:
      "100% merino wool long-sleeve base layer, 180gsm, naturally odour resistant, flatlock seams. Great under a shell in cold, wet conditions.",
    url: "https://demo.example.com/products/fell-runner-merino",
    image_url: "https://picsum.photos/seed/merino/400/300",
    price: 55.0,
    currency: "GBP",
    in_stock: true,
    tags: ["clothing", "base-layer", "merino", "running"],
    metadata: { fabric: "merino", gsm: 180 },
  },
  {
    external_id: "sku-1005",
    title: "Storm Shield 3L Hardshell Jacket",
    description:
      "Fully seam-taped 3-layer hardshell with 20,000mm waterproof rating, pit zips, helmet-compatible hood and YKK AquaGuard zips.",
    url: "https://demo.example.com/products/storm-shield-jacket",
    image_url: "https://picsum.photos/seed/jacket/400/300",
    price: 249.0,
    currency: "GBP",
    in_stock: true,
    tags: ["clothing", "jacket", "waterproof", "hardshell"],
    metadata: { waterproof_mm: 20000, layers: 3 },
  },
  {
    external_id: "sku-1006",
    title: "TrailLite 45L Hiking Backpack",
    description:
      "45 litre hiking pack with adjustable back system, integrated rain cover, hip belt pockets and hydration bladder sleeve. 1.4 kg.",
    url: "https://demo.example.com/products/traillite-45",
    image_url: "https://picsum.photos/seed/pack/400/300",
    price: 129.0,
    currency: "GBP",
    in_stock: true,
    tags: ["pack", "hiking", "backpack"],
    metadata: { volume_l: 45, weight_kg: 1.4 },
  },
  {
    external_id: "sku-1007",
    title: "Ember Titanium Camping Stove",
    description:
      "Ultralight 45g titanium canister stove with piezo ignition. Boils 500ml of water in under three minutes.",
    url: "https://demo.example.com/products/ember-stove",
    image_url: "https://picsum.photos/seed/stove/400/300",
    price: 42.0,
    currency: "GBP",
    in_stock: true,
    tags: ["camping", "stove", "ultralight"],
    metadata: { weight_g: 45, ignition: "piezo" },
  },
  {
    external_id: "sku-1008",
    title: "Glacier Polarised Sunglasses",
    description:
      "Category 4 polarised glacier sunglasses with removable side shields. Not suitable for driving.",
    url: "https://demo.example.com/products/glacier-sunglasses",
    image_url: "https://picsum.photos/seed/sun/400/300",
    price: 68.0,
    currency: "GBP",
    in_stock: true,
    tags: ["accessories", "sunglasses", "mountaineering"],
    metadata: { lens_category: 4, polarised: true },
  },
];

const DEMO_POLICIES = [
  {
    kind: "shipping",
    title: "Shipping and delivery",
    content:
      "Free standard UK delivery on orders over 50 GBP, otherwise 3.95 GBP. Standard delivery takes 2 to 4 working days. Next-day delivery is 6.95 GBP for orders placed before 2pm. We ship to the UK and EU only.",
  },
  {
    kind: "returns",
    title: "Returns and refunds",
    content:
      "You can return unworn items within 60 days for a full refund. Returns are free within the UK using the prepaid label in your parcel. Refunds are processed within 5 working days of the item arriving back at our warehouse.",
  },
  {
    kind: "sizing",
    title: "Footwear sizing guide",
    content:
      "Our trail shoes run true to size. If you are between sizes or plan to wear thick hiking socks, we recommend going half a size up. Free exchanges are available on all footwear.",
  },
];

async function main() {
  const { apiKey, publicKey } = generateKeys();

  const [tenant] = await sql<{ id: string }[]>`
    INSERT INTO tenants (name, platform, api_key, public_key)
    VALUES ('Demo Outdoor Co', 'custom', ${apiKey}, ${publicKey})
    RETURNING id
  `;
  console.log(`Tenant created: ${tenant.id}`);

  const chunkTexts = DEMO_PRODUCTS.map(productToChunk);
  console.log(`Embedding ${chunkTexts.length} product chunks...`);
  const productEmbeddings = await embedDocuments(
    DEMO_PRODUCTS.map((p, i) => ({ title: p.title, text: chunkTexts[i] }))
  );

  for (let i = 0; i < DEMO_PRODUCTS.length; i++) {
    const p = DEMO_PRODUCTS[i];
    const [row] = await sql<{ id: string }[]>`
      INSERT INTO products (
        tenant_id, external_id, title, description, url, image_url,
        price, currency, in_stock, tags, metadata, content_hash
      ) VALUES (
        ${tenant.id}, ${p.external_id}, ${p.title}, ${p.description ?? ""},
        ${p.url ?? null}, ${p.image_url ?? null}, ${p.price ?? null},
        ${p.currency ?? "GBP"}, ${p.in_stock !== false}, ${p.tags ?? []},
        ${sql.json((p.metadata ?? {}) as never)}, ${contentHash(p)}
      ) RETURNING id
    `;
    await sql`
      INSERT INTO chunks (tenant_id, product_id, content, embedding)
      VALUES (${tenant.id}, ${row.id}, ${chunkTexts[i]},
              ${toVectorLiteral(productEmbeddings[i])}::vector)
    `;
  }
  console.log(`Inserted ${DEMO_PRODUCTS.length} products with chunks.`);

  console.log(`Embedding ${DEMO_POLICIES.length} policies...`);
  const policyEmbeddings = await embedDocuments(
    DEMO_POLICIES.map((p) => ({ title: p.title, text: p.content }))
  );
  for (let i = 0; i < DEMO_POLICIES.length; i++) {
    const p = DEMO_POLICIES[i];
    await sql`
      INSERT INTO policies (tenant_id, kind, title, content, embedding)
      VALUES (${tenant.id}, ${p.kind}, ${p.title}, ${p.content},
              ${toVectorLiteral(policyEmbeddings[i])}::vector)
    `;
  }
  console.log(`Inserted ${DEMO_POLICIES.length} policies.`);

  console.log("\nDone. Your keys:");
  console.log(`  Secret API key (ingest/webhooks): ${apiKey}`);
  console.log(`  Public key (widget/query):        ${publicKey}`);
  console.log("\nTry it in the playground at http://localhost:3000");

  await sql.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
