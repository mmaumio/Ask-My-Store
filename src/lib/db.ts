import postgres from "postgres";

/**
 * Single postgres.js client, cached across hot reloads and reused across
 * serverless invocations that share a warm lambda. Keep max low: on Vercel
 * every concurrent invocation gets its own pool, so 1 connection per
 * instance is the safe default with Neon/Supabase poolers.
 */
type Sql = ReturnType<typeof postgres>;

declare global {
  // eslint-disable-next-line no-var
  var __sql: Sql | undefined;
}

function connect(): Sql {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set");
  }

  // Neon's copied URLs include channel_binding, which postgres.js would pass to
  // the server as a setting, and the server then refuses the connection.
  const databaseUrl = new URL(connectionString);
  databaseUrl.searchParams.delete("channel_binding");

  return postgres(databaseUrl.toString(), {
    max: 1,
    idle_timeout: 20,
    connect_timeout: 10,
    ssl: connectionString.includes("localhost") ? false : "require",
  });
}

const client = (): Sql => (globalThis.__sql ??= connect());

/**
 * Connects on first use rather than on import, so `next build` works without
 * DATABASE_URL (Vercel Preview builds and CI).
 */
export const sql = new Proxy((() => {}) as unknown as Sql, {
  apply: (_target, _thisArg, args) => Reflect.apply(client(), undefined, args),
  get: (_target, prop) => Reflect.get(client(), prop),
});

/** Serialise a number[] into pgvector's text format: '[0.1,0.2,...]' */
export function toVectorLiteral(embedding: number[]): string {
  return `[${embedding.join(",")}]`;
}
