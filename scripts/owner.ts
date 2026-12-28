/**
 * Give someone a sign-in for a shop, or reset a forgotten password.
 * Needs DATABASE_URL. Prints a new password to pass on.
 *
 *   npm run owner -- owner@example.com                  reset the password
 *   npm run owner -- owner@example.com ams_pk_...       new sign-in for that shop
 */
import { randomBytes } from "crypto";
import { sql } from "../src/lib/db";
import { hashPassword } from "../src/lib/password";

async function main() {
  const [rawEmail, publicKey] = process.argv.slice(2);
  const email = rawEmail?.trim().toLowerCase();
  if (!email?.includes("@")) throw new Error("Usage: npm run owner -- owner@example.com [ams_pk_...]");

  const password = randomBytes(12).toString("base64url");
  const hash = await hashPassword(password);

  const [owner] = publicKey
    ? await sql<{ id: string; name: string }[]>`
        INSERT INTO owners (tenant_id, email, password_hash)
        SELECT id, ${email}, ${hash} FROM tenants WHERE public_key = ${publicKey}
        ON CONFLICT (email) DO NOTHING
        RETURNING id, (SELECT name FROM tenants WHERE id = tenant_id) AS name`
    : await sql<{ id: string; name: string }[]>`
        UPDATE owners SET password_hash = ${hash} WHERE email = ${email}
        RETURNING id, (SELECT name FROM tenants WHERE id = tenant_id) AS name`;
  if (!owner) {
    throw new Error(publicKey ? "No shop has that public key, or the email already has an account." : "No account has that email.");
  }
  await sql`DELETE FROM owner_sessions WHERE owner_id = ${owner.id}`; // sign out everywhere

  console.log(`Shop:     ${owner.name}\nEmail:    ${email}\nPassword: ${password}`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => sql.end());
