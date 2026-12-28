/**
 * Apply db/migrations/*.sql in order, each exactly once.
 *
 *   npm run db:migrate
 *
 * With --production-only (used by the Vercel build) it does nothing unless this
 * is a production deployment, so previews can never change a database.
 */
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import postgres from "postgres";

const DIR = new URL("../db/migrations/", import.meta.url);

async function readMigrations() {
  const names = (await readdir(DIR)).filter((name) => name.endsWith(".sql")).sort();
  const seen = new Set();
  for (const name of names) {
    const number = /^(\d{4})_[a-z0-9_]+\.sql$/.exec(name)?.[1];
    if (!number) throw new Error(`${name}: name migrations like 0002_add_uploads.sql`);
    if (seen.has(number)) throw new Error(`${name}: migration number ${number} is used twice`);
    seen.add(number);
  }
  return Promise.all(
    names.map(async (name) => {
      const text = (await readFile(new URL(name, DIR), "utf8")).replace(/\r\n/g, "\n");
      return { name, text, checksum: createHash("sha256").update(text).digest("hex") };
    })
  );
}

async function migrate() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const migrations = await readMigrations();

  const url = new URL(process.env.DATABASE_URL);
  url.searchParams.delete("channel_binding"); // see src/lib/db.ts
  const sql = postgres(url.toString(), {
    max: 1,
    connect_timeout: 30,
    ssl: url.hostname === "localhost" ? false : "require",
    onnotice: () => {},
  });

  try {
    // One transaction: all or nothing, and safe behind Neon's pooler, where
    // session-level locks are not.
    await sql.begin(async (tx) => {
      await tx`SET LOCAL lock_timeout = '30s'`;
      await tx`SELECT pg_advisory_xact_lock(hashtext('ask-my-store:migrations'))`;
      await tx`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          name       text PRIMARY KEY,
          checksum   text NOT NULL,
          applied_at timestamptz NOT NULL DEFAULT now()
        )
      `;
      const rows = await tx`SELECT name, checksum FROM schema_migrations`;
      const applied = new Map(rows.map((row) => [row.name, row.checksum]));

      let count = 0;
      for (const { name, text, checksum } of migrations) {
        if (applied.has(name)) {
          if (applied.get(name) !== checksum) {
            throw new Error(`${name} was edited after it was applied. Add a new migration instead.`);
          }
          continue;
        }
        console.log(`Applying ${name}`);
        await tx.unsafe(text);
        await tx`INSERT INTO schema_migrations (name, checksum) VALUES (${name}, ${checksum})`;
        count++;
      }
      console.log(count > 0 ? `Applied ${count} migration(s).` : "Database is up to date.");
    });
  } finally {
    await sql.end();
  }
}

if (process.argv.includes("--production-only") && process.env.VERCEL_ENV !== "production") {
  console.log("Not a production deployment, skipping migrations.");
} else {
  migrate().catch((err) => {
    // Message only: build logs should not carry connection details.
    console.error(`Migration failed: ${err.message}`);
    process.exit(1);
  });
}
