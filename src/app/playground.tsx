"use client";

import { useRef, useState } from "react";

type ProductCard = {
  id: string;
  title: string;
  url: string | null;
  image_url: string | null;
  price: string | null;
  currency: string;
  in_stock: boolean;
};

type LogLine = { t: number; raw: string };

export function Playground({ demoKey }: { demoKey: string }) {
  const [publicKey, setPublicKey] = useState(demoKey);
  const [question, setQuestion] = useState("Do you have waterproof trail shoes under £100?");
  const [inStockOnly, setInStockOnly] = useState(false);
  const [maxPrice, setMaxPrice] = useState("");
  const [answer, setAnswer] = useState("");
  const [products, setProducts] = useState<ProductCard[]>([]);
  const [events, setEvents] = useState<LogLine[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const startRef = useRef(0);

  async function run(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !publicKey || !question.trim()) return;

    setBusy(true);
    setAnswer("");
    setProducts([]);
    setEvents([]);
    setError("");
    startRef.current = Date.now();

    const filters: Record<string, unknown> = {};
    if (inStockOnly) filters.inStockOnly = true;
    if (maxPrice) filters.maxPrice = Number(maxPrice);

    try {
      const res = await fetch("/api/query", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Public-Key": publicKey },
        body: JSON.stringify({
          question,
          filters: Object.keys(filters).length ? filters : undefined,
        }),
      });
      if (!res.ok || !res.body) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error ?? `HTTP ${res.status}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split("\n\n");
        buffer = parts.pop() ?? "";
        for (const part of parts) {
          const line = part.trim();
          if (!line.startsWith("data: ")) continue;
          const evt = JSON.parse(line.slice(6));
          setEvents((prev) => [...prev, { t: Date.now() - startRef.current, raw: summarise(evt) }]);
          if (evt.type === "sources") setProducts(evt.products);
          if (evt.type === "token") setAnswer((prev) => prev + evt.text);
          if (evt.type === "error") setError(evt.message);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={s.main}>
      <header style={s.header}>
        <div style={s.brandRow}>
          <span style={s.dot} aria-hidden />
          <h1 style={s.h1}>Ask My Store</h1>
          <span style={s.badge}>playground</span>
        </div>
        <p style={s.sub}>
          Query a tenant catalogue with a public key and watch the grounded answer stream in,
          event by event. The key below belongs to the demo shop.
        </p>
        <p style={s.sub}>
          <a href="/demo" style={s.link}>See it as a shopper would in the demo store</a>
        </p>
      </header>

      <form onSubmit={run} style={s.form}>
        <label style={s.label}>
          Public key
          <input
            style={s.input}
            value={publicKey}
            onChange={(e) => setPublicKey(e.target.value)}
            placeholder="ams_pk_..."
            spellCheck={false}
          />
        </label>
        <label style={s.label}>
          Question
          <input
            style={s.input}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={500}
          />
        </label>
        <div style={s.filterRow}>
          <label style={s.check}>
            <input
              type="checkbox"
              checked={inStockOnly}
              onChange={(e) => setInStockOnly(e.target.checked)}
            />{" "}
            In stock only
          </label>
          <label style={{ ...s.label, flex: 1 }}>
            Max price
            <input
              style={s.input}
              type="number"
              min="0"
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
              placeholder="e.g. 100"
            />
          </label>
          <button type="submit" style={{ ...s.button, opacity: busy ? 0.6 : 1 }} disabled={busy}>
            {busy ? "Streaming…" : "Ask"}
          </button>
        </div>
      </form>

      {error && <p style={s.error}>{error}</p>}

      {products.length > 0 && (
        <section style={s.section}>
          <h2 style={s.h2}>Products shown</h2>
          <div style={s.cards}>
            {products.map((p) => (
              <a key={p.id} href={p.url ?? "#"} target="_blank" rel="noopener" style={s.card}>
                {p.image_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.image_url} alt="" style={s.cardImg} />
                )}
                <div style={s.cardBody}>
                  <div style={s.cardTitle}>{p.title}</div>
                  <div style={s.cardMeta}>
                    {p.price ? `${p.currency} ${p.price}` : ""}
                    {!p.in_stock && <span style={s.oos}> · out of stock</span>}
                  </div>
                </div>
              </a>
            ))}
          </div>
        </section>
      )}

      {answer && (
        <section style={s.section}>
          <h2 style={s.h2}>Grounded answer</h2>
          <p style={s.answer}>{answer}</p>
        </section>
      )}

      {events.length > 0 && (
        <section style={s.section}>
          <h2 style={s.h2}>Event stream</h2>
          <div style={s.logBox}>
            {events.map((e, i) => (
              <div key={i} style={s.logLine}>
                <span style={s.logTime}>+{e.t}ms</span> {e.raw}
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}

function summarise(evt: { type: string; products?: unknown[]; text?: string; message?: string }) {
  if (evt.type === "sources") return `sources (${evt.products?.length ?? 0} products)`;
  if (evt.type === "token") return `token ${JSON.stringify(evt.text)}`;
  if (evt.type === "done") return "done";
  return `${evt.type} ${evt.message ?? ""}`;
}

const s: Record<string, React.CSSProperties> = {
  main: { maxWidth: 720, margin: "0 auto", padding: "48px 20px 80px" },
  header: { marginBottom: 28 },
  brandRow: { display: "flex", alignItems: "center", gap: 10 },
  dot: {
    width: 12, height: 12, borderRadius: "50%",
    background: "var(--amber)", boxShadow: "0 0 0 4px rgba(245,166,35,.18)",
  },
  h1: { fontSize: 26, margin: 0, letterSpacing: "-0.02em" },
  badge: {
    fontFamily: "var(--mono)", fontSize: 11, color: "var(--ink-soft)",
    border: "1px solid var(--line)", borderRadius: 20, padding: "2px 10px",
    background: "var(--card)", textTransform: "uppercase", letterSpacing: "0.08em",
  },
  sub: { color: "var(--ink-soft)", fontSize: 14, lineHeight: 1.6, marginTop: 10 },
  link: { color: "var(--ink)", fontWeight: 600 },
  form: {
    background: "var(--card)", border: "1px solid var(--line)", borderRadius: 12,
    padding: 18, display: "flex", flexDirection: "column", gap: 12,
  },
  label: { display: "flex", flexDirection: "column", gap: 6, fontSize: 12, fontWeight: 600 },
  input: {
    border: "1px solid var(--line)", borderRadius: 8, padding: "10px 12px",
    fontSize: 14, fontFamily: "inherit", outlineColor: "var(--ink)",
  },
  filterRow: { display: "flex", alignItems: "flex-end", gap: 14, flexWrap: "wrap" },
  check: { fontSize: 13, display: "flex", alignItems: "center", gap: 6, paddingBottom: 12 },
  button: {
    background: "var(--ink)", color: "#fff", border: 0, borderRadius: 8,
    padding: "10px 22px", fontSize: 14, cursor: "pointer", height: 40,
  },
  error: { color: "var(--red)", fontSize: 14 },
  section: { marginTop: 26 },
  h2: {
    fontSize: 12, textTransform: "uppercase", letterSpacing: "0.1em",
    color: "var(--ink-soft)", margin: "0 0 10px", fontFamily: "var(--mono)",
  },
  cards: { display: "flex", gap: 12, overflowX: "auto", paddingBottom: 4 },
  card: {
    flex: "0 0 170px", background: "var(--card)", border: "1px solid var(--line)",
    borderRadius: 10, overflow: "hidden", textDecoration: "none", color: "var(--ink)",
  },
  cardImg: { width: "100%", height: 96, objectFit: "cover", display: "block" },
  cardBody: { padding: 10 },
  cardTitle: { fontSize: 13, fontWeight: 600, lineHeight: 1.35 },
  cardMeta: { fontSize: 12, color: "var(--ink-soft)", marginTop: 4 },
  oos: { color: "var(--red)", fontWeight: 600 },
  answer: {
    background: "var(--card)", border: "1px solid var(--line)",
    borderLeft: "3px solid var(--amber)", borderRadius: 10,
    padding: 16, fontSize: 15, lineHeight: 1.65, whiteSpace: "pre-wrap", margin: 0,
  },
  logBox: {
    background: "var(--ink)", color: "#c9cee6", borderRadius: 10, padding: 14,
    fontFamily: "var(--mono)", fontSize: 12, lineHeight: 1.7,
    maxHeight: 220, overflowY: "auto",
  },
  logLine: { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" },
  logTime: { color: "var(--amber)", display: "inline-block", minWidth: 64 },
};
