import { createHash, randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "crypto";

const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function derive(password: string, salt: Buffer, options: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password.normalize("NFKC"), salt, 32, options, (err, key) => (err ? reject(err) : resolve(key)))
  );
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, SCRYPT);
  return `scrypt$${SCRYPT.N}$${salt.toString("base64")}$${key.toString("base64")}`;
}

/** Takes as long for an unknown email as for a wrong password, so neither gives the other away. */
export async function verifyPassword(password: string, stored: string | undefined): Promise<boolean> {
  const [, n, salt, key] = (stored ?? "").split("$");
  if (!key) {
    await derive(password, randomBytes(16), SCRYPT);
    return false;
  }
  const expected = Buffer.from(key, "base64");
  const actual = await derive(password, Buffer.from(salt, "base64"), { ...SCRYPT, N: Number(n) });
  return timingSafeEqual(actual, expected);
}

export function sameSecret(a: string, b: string): boolean {
  return timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
}
