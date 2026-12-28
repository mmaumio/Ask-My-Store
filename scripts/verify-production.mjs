/**
 * Check a live release: node scripts/verify-production.mjs <url> <commit sha>
 */
const [base, commit] = process.argv.slice(2);
if (!base || !commit) {
  console.error("Usage: node scripts/verify-production.mjs <url> <commit sha>");
  process.exit(2);
}

// Demo shop's public key: read-only, and already visible in any page using the widget.
const DEMO_PUBLIC_KEY = "ams_pk_9b435c2eb222e621e3e48d6118f4e1380d7e3081d4b1e7b0";

const request = (path, init) =>
  fetch(new URL(path, base), { ...init, signal: AbortSignal.timeout(60_000) });

async function newVersionIsLive() {
  const res = await request("/api/health");
  const body = await res.json();
  if (body.commit !== commit) throw new Error(`live commit is ${body.commit}, expected ${commit}`);
  if (!body.ok) throw new Error("the database is not ready");
}

async function pageLoads(path) {
  const res = await request(path);
  if (!res.ok) throw new Error(`${path} returned ${res.status}`);
}

async function questionGetsAnswered() {
  const res = await request("/api/query", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Public-Key": DEMO_PUBLIC_KEY },
    body: JSON.stringify({ question: "What is your returns policy?" }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`/api/query returned ${res.status}`);
  if (!text.includes('"type":"token"') || !text.includes('"type":"done"')) {
    throw new Error("/api/query did not finish an answer");
  }
}

async function check(name, run, attempts, waitMs) {
  for (let attempt = 1; ; attempt++) {
    try {
      await run();
      console.log(`ok: ${name}`);
      return;
    } catch (err) {
      if (attempt >= attempts) throw new Error(`${name}: ${err.message}`);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
}

try {
  await check("new version is live and its database is ready", newVersionIsLive, 12, 10_000);
  await check("home page loads", () => pageLoads("/"), 3, 5_000);
  await check("widget loads", () => pageLoads("/widget.js"), 3, 5_000);
  await check("demo store loads", () => pageLoads("/demo"), 3, 5_000);
  // The free Gemini tier is limited per minute, so wait that out before failing.
  await check("a real question gets an answer", questionGetsAnswered, 3, 30_000);
} catch (err) {
  console.error(`FAILED ${err.message}`);
  process.exit(1);
}
