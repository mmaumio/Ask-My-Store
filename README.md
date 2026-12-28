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
npm run db:migrate  # applies db/migrations
npm run seed        # demo tenant + catalogue, prints your keys
npm run dev
```

4. Set `DEMO_PUBLIC_KEY` in `.env.local` to the printed `ams_pk_...` key and restart.
5. Open http://localhost:3000/demo for the demo storefront, or http://localhost:3000 for the playground, and ask: "Do you have waterproof trail shoes under £100?"

## Deployment

Vercel is connected to this repository, so a merge to `master` releases to production.

1. A pull request runs `.github/workflows/ci.yml`: install, build without secrets, migrations against an empty Postgres with pgvector, and a check that the app starts.
2. Merging starts the Vercel production build (`vercel-build` in `package.json`). It stops if a required environment variable is missing, builds the app, then applies new database migrations. If any step fails, the previous release stays live.
3. After the release, `.github/workflows/verify-production.yml` checks the live site: the new version is serving, the database is ready, and a real question gets an answer.

Preview builds need no environment variables and never run migrations. Do not give Preview the production `DATABASE_URL`.

Environment variables, set in Vercel for Production: `DATABASE_URL`, `GOOGLE_GENERATIVE_AI_API_KEY`, `CRON_SECRET`. `OWNER_INVITE_CODE` is optional and opens sign-up for shop owners. A changed value applies from the next deployment. `vercel.json` registers the reconcile cron at 03:00 UTC daily, and it is refused until `CRON_SECRET` is set.

### Changing the database

Add a new file such as `db/migrations/0002_add_uploads.sql`. Never edit a file that has already been released; the migration runner refuses it.

- Only add things (tables, or columns that are nullable or have a default). The previous release keeps running against the new schema for a moment, and rolling back the app does not roll back the database.
- All pending files run in one transaction, so `CREATE INDEX CONCURRENTLY` is not supported.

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

## Shop owner dashboard

Shop owners look after their own shop at `/dashboard`, without touching the API:

- **Products:** upload an Excel or CSV file. Shopify and WooCommerce exports are recognised, and any other spreadsheet gets a column picker and a preview. Products can also be added, edited and deleted by hand.
- **Store information:** delivery, returns, sizing and common questions.
- **Add to your website:** the widget code to copy, and a sample page to try it on.

Uploads are saved at once and then embedded a few at a time while the page is open. If Gemini's rate limit is reached, the dashboard waits and tries again, and the nightly reconcile finishes what is left.

Set `OWNER_INVITE_CODE` to let owners sign up at `/signup` (or send them `/signup?code=...`). Without it, sign-up is closed. A shop can hold 2,000 products, set in `src/lib/schemas.ts`.

There is no email service, so the person running the app resets passwords:

```bash
npm run owner -- owner@example.com              # new password for an account
npm run owner -- owner@example.com ams_pk_...   # new sign-in for an existing shop
```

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
