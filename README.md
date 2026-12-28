# Ask My Store

A Vercel-native RAG shopping assistant for e-commerce catalogues. Merchants sync their products and store policies in, drop one script tag on their storefront, and shoppers get grounded, streamed answers with product cards. Multi-tenant from day one, one Postgres database with pgvector, no vector DB vendor.

## Architecture

```
Storefront (widget.js)
      | X-Public-Key
      v
POST /api/query  ->  retrieval.ts (tenant-scoped HNSW cosine search + filters)
                 ->  ai.ts (Gemini via Vercel AI SDK, grounded system prompt)
                 ->  SSE stream: product cards -> tokens -> done
                 ->  query_logs

Shopify / WooCommerce
      | secret key
      v
POST /api/ingest            bulk sync, content-hash skip, embed only changes
POST /api/webhooks/product  real-time single product upsert/delete
GET  /api/cron/reconcile    nightly safety net for missed or failed embeds
```

Key design decisions:

- One chunk per product. Product records are short; splitting them separates the price from the title and hurts grounding. The retrieval unit equals the recommendation unit.
- Content hashing everywhere. Re-syncing a full catalogue only pays embedding cost for rows that actually changed.
- Tenant isolation at the SQL layer. Every retrieval query is pinned to a tenant_id; public keys can only read, secret keys can only write.
- Embeddings: Google gemini-embedding-2 (1536 dims). Answers: Gemini 3.5 Flash-Lite, grounded-only system prompt.

## Setup

1. Create a Postgres database with pgvector (Neon, Supabase, or Vercel Postgres).
2. Copy `.env.example` to `.env.local` and fill in `DATABASE_URL`, `GOOGLE_GENERATIVE_AI_API_KEY`, `CRON_SECRET`.
3. Install and initialise:

```bash
npm install
npm run db:schema   # applies db/schema.sql
npm run seed        # demo tenant + catalogue, prints your keys
npm run dev
```

4. Set `DEMO_PUBLIC_KEY` in `.env.local` to the printed `ams_pk_...` key and restart.
5. Open http://localhost:3000/demo for the demo storefront, or http://localhost:3000 for the playground, and ask: "Do you have waterproof trail shoes under £100?"

## Deploy to Vercel

```bash
vercel
```

Set the three environment variables in the Vercel dashboard. `vercel.json` registers the reconcile cron at 03:00 UTC daily; Vercel injects `CRON_SECRET` as the bearer token automatically when configured in project settings.

## Embedding the widget

```html
<script src="https://YOUR-APP.vercel.app/widget.js"
        data-public-key="ams_pk_..."
        data-title="Ask us anything"
        data-color="#1a1f36"
        defer></script>
```

Your own buttons can open the chat with `AskMyStore.open()` or `AskMyStore.ask("Is it in stock?")`. The chat is kept in the shopper's browser tab, so it carries on from page to page.

## Cards and follow-up questions

- The model names the products its answer is about, and only those become cards. A price limit in the question ("under £100") is also enforced in code.
- The server keeps no chat state. The widget sends the last few turns as `history` and the last cards as `shown_product_ids`, so "do you have it in blue?" works.

## API quick reference

Ingest (secret key):

```bash
curl -X POST https://YOUR-APP.vercel.app/api/ingest \
  -H "Authorization: Bearer ams_sk_..." \
  -H "Content-Type: application/json" \
  -d '{"products":[{"external_id":"123","title":"Blue Tee","price":19.99,"in_stock":true}],
       "policies":[{"kind":"returns","title":"Returns","content":"60 day returns."}]}'
```

Query (public key):

```bash
curl -N -X POST https://YOUR-APP.vercel.app/api/query \
  -H "X-Public-Key: ams_pk_..." \
  -H "Content-Type: application/json" \
  -d '{"question":"What is your returns policy?","filters":{"inStockOnly":true}}'
```

Webhook (secret key):

```bash
curl -X POST https://YOUR-APP.vercel.app/api/webhooks/product \
  -H "Authorization: Bearer ams_sk_..." \
  -H "Content-Type: application/json" \
  -d '{"event":"product.updated","product":{"external_id":"123","title":"Blue Tee","price":14.99,"in_stock":false}}'
```

## Platform integration notes

- Shopify: subscribe to `products/create`, `products/update`, `products/delete` webhooks in your app or via a Flow HTTP action, map the payload to the webhook body above.
- WooCommerce: hook `woocommerce_update_product` / `woocommerce_delete_product` in a small mu-plugin and `wp_remote_post` to the webhook endpoint. Bulk-sync existing catalogues through `/api/ingest` in batches of up to 500.
