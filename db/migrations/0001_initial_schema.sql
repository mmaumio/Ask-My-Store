-- Ask My Store: schema for a multi-tenant e-commerce RAG service.
-- Requires Postgres 15+ with the pgvector extension (Neon, Supabase, Vercel Postgres all support it).
-- Applied by scripts/migrate.mjs. Do not edit: add a new numbered file instead.

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto; -- gen_random_uuid()

-- ---------------------------------------------------------------------------
-- Tenants: one row per store. api_key is the SECRET key used for ingest and
-- webhooks (server to server). public_key is safe to embed in the widget and
-- can only be used to ask questions.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tenants (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  platform    text NOT NULL DEFAULT 'custom' CHECK (platform IN ('shopify', 'woocommerce', 'custom')),
  api_key     text NOT NULL UNIQUE,
  public_key  text NOT NULL UNIQUE,
  settings    jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Products: the canonical catalogue mirror. content_hash lets ingest and the
-- reconcile cron skip re-embedding rows whose content has not changed.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS products (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  external_id  text NOT NULL,               -- Shopify/Woo product id
  title        text NOT NULL,
  description  text NOT NULL DEFAULT '',
  url          text,
  image_url    text,
  price        numeric(12, 2),
  currency     text NOT NULL DEFAULT 'GBP',
  in_stock     boolean NOT NULL DEFAULT true,
  tags         text[] NOT NULL DEFAULT '{}',
  metadata     jsonb NOT NULL DEFAULT '{}'::jsonb,
  content_hash text NOT NULL,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, external_id)
);

CREATE INDEX IF NOT EXISTS products_tenant_idx ON products (tenant_id);
CREATE INDEX IF NOT EXISTS products_tenant_stock_idx ON products (tenant_id, in_stock);

-- ---------------------------------------------------------------------------
-- Chunks: one chunk per product (title + description + facts flattened into a
-- single passage). embedding dimension is 1536, set in src/lib/ai.ts.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS chunks (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  product_id  uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  content     text NOT NULL,
  embedding   vector(1536) NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id)                        -- one chunk per product
);

CREATE INDEX IF NOT EXISTS chunks_tenant_idx ON chunks (tenant_id);

-- Approximate nearest neighbour search. HNSW gives better recall than IVFFlat
-- at small-to-medium catalogue sizes and needs no training step.
CREATE INDEX IF NOT EXISTS chunks_embedding_hnsw_idx
  ON chunks USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

-- ---------------------------------------------------------------------------
-- Policies: shipping, returns, sizing, FAQ passages. Retrieved alongside
-- product chunks so the assistant can answer non-product questions.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS policies (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('shipping', 'returns', 'sizing', 'faq', 'other')),
  title       text NOT NULL,
  content     text NOT NULL,
  embedding   vector(1536) NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS policies_tenant_idx ON policies (tenant_id);

CREATE INDEX IF NOT EXISTS policies_embedding_hnsw_idx
  ON policies USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

-- ---------------------------------------------------------------------------
-- Query logs: every widget question, its answer, which products matched and
-- how long the round trip took. This is the analytics goldmine for merchants.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS query_logs (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  question            text NOT NULL,
  answer              text,
  matched_product_ids uuid[] NOT NULL DEFAULT '{}',
  latency_ms          integer,
  created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS query_logs_tenant_created_idx
  ON query_logs (tenant_id, created_at DESC);
