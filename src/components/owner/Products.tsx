"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { OwnerProduct } from "@/lib/schemas";
import { api, count, message } from "./api";
import type { ShopInfo } from "./Dashboard";
import Upload from "./Upload";
import s from "./owner.module.css";

type Listed = Omit<OwnerProduct, "url" | "image_url" | "price"> & {
  url: string | null;
  image_url: string | null;
  price: number | null;
  ready: boolean;
};
type Listing = { products: Listed[]; total: number; matching: number; pending: number; pages: number };
type Draft = {
  external_id: string | null;
  title: string;
  description: string;
  price: string;
  in_stock: boolean;
  url: string;
  image_url: string;
  tags: string;
  currency: string;
  metadata: OwnerProduct["metadata"];
};

export default function Products({ shop, pending, onPending }: { shop: ShopInfo; pending: number; onPending: (n: number) => void }) {
  const [listing, setListing] = useState<Listing | null>(null);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const request = ++latest.current;
    try {
      const data = await api<Listing>(`products?q=${encodeURIComponent(search)}&page=${page}`);
      if (request !== latest.current) return; // a newer search has started
      setListing(data);
      if (page > data.pages) setPage(data.pages);
      onPending(data.pending);
    } catch (err) {
      if (request === latest.current) setError(message(err));
    }
  }, [search, page, onPending]);

  useEffect(() => {
    const timer = setTimeout(load, 200);
    return () => clearTimeout(timer);
  }, [load]);

  // Refresh the "Preparing" labels once everything is ready.
  const wasPending = useRef(false);
  useEffect(() => {
    if (wasPending.current && pending === 0) void load();
    wasPending.current = pending > 0;
  }, [pending, load]);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
      setDraft(null);
      await load();
    } catch (err) {
      setError(message(err));
    }
    setBusy(false);
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    void run(() =>
      api("products", "POST", {
        products: [
          {
            external_id: draft.external_id ?? `manual-${crypto.randomUUID()}`,
            title: draft.title,
            description: draft.description || undefined,
            price: draft.price === "" ? undefined : Number(draft.price),
            currency: draft.currency,
            in_stock: draft.in_stock,
            url: draft.url || undefined,
            image_url: draft.image_url || undefined,
            tags: draft.tags.split(",").map((t) => t.trim()).filter(Boolean),
            metadata: draft.metadata,
          },
        ],
      })
    );
  }

  const edit = (p: Listed) => {
    setError("");
    setDraft({
      external_id: p.external_id,
      title: p.title,
      description: p.description ?? "",
      price: p.price === null ? "" : String(p.price),
      in_stock: p.in_stock !== false,
      url: p.url ?? "",
      image_url: p.image_url ?? "",
      tags: (p.tags ?? []).join(", "),
      currency: p.currency ?? shop.currency,
      // Only plain facts can be saved here, and only those reach the assistant.
      metadata: Object.fromEntries(
        Object.entries(p.metadata ?? {}).filter(([, v]) => ["string", "number", "boolean"].includes(typeof v))
      ),
    });
  };
  const add = () => {
    setError("");
    setDraft({
      external_id: null, title: "", description: "", price: "", in_stock: true,
      url: "", image_url: "", tags: "", currency: shop.currency, metadata: {},
    });
  };

  const errorLine = error && (
    <p role="alert" className={s.error}>
      {error}
    </p>
  );

  return (
    <>
      <div hidden={draft !== null}>
        <Upload shop={shop} hasProducts={(listing?.total ?? 0) > 0} onSaved={load} />
      </div>

      {draft ? (
        <form onSubmit={save} className={s.panel}>
          <h2 className={s.h2}>{draft.external_id ? "Edit product" : "Add a product"}</h2>
          <label className={s.field}>
            Product name
            <input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} required maxLength={300} />
          </label>
          <label className={s.field}>
            Description <span className={s.hint}>Materials, sizes and uses help the assistant recommend it.</span>
            <textarea rows={5} maxLength={4000} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
          </label>
          <label className={s.field}>
            Price in {draft.currency}
            <input type="number" min="0" step="0.01" value={draft.price} onChange={(e) => setDraft({ ...draft, price: e.target.value })} />
          </label>
          <label className={s.check}>
            <input type="checkbox" checked={draft.in_stock} onChange={(e) => setDraft({ ...draft, in_stock: e.target.checked })} />
            In stock
          </label>
          <label className={s.field}>
            Product page link
            <input type="url" value={draft.url} placeholder="https://" onChange={(e) => setDraft({ ...draft, url: e.target.value })} />
          </label>
          <label className={s.field}>
            Image link
            <input type="url" value={draft.image_url} placeholder="https://" onChange={(e) => setDraft({ ...draft, image_url: e.target.value })} />
          </label>
          <label className={s.field}>
            Tags <span className={s.hint}>Separate them with commas.</span>
            <input value={draft.tags} onChange={(e) => setDraft({ ...draft, tags: e.target.value })} />
          </label>
          {draft.external_id && !draft.external_id.startsWith("manual-") && (
            <p className={s.muted}>The next file you upload with this product in it will replace these changes.</p>
          )}
          {errorLine}
          <div className={s.actions}>
            <button className={s.primary} disabled={busy}>
              {busy ? "Saving…" : "Save product"}
            </button>
            <button type="button" className={s.secondary} onClick={() => setDraft(null)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <section className={s.panel}>
          <div className={s.row}>
            <h2 className={s.h2}>{listing ? count(listing.total, "product") : "Products"}</h2>
            <button className={s.secondary} onClick={add}>
              Add one by hand
            </button>
          </div>
          {errorLine}
          {listing && listing.total > 0 && (
            <>
              <label className={s.field}>
                Find a product
                <input
                  type="search"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                />
              </label>
              {listing.matching === 0 && <p>No product names match your search.</p>}
              <ul className={s.products}>
                {listing.products.map((p) => (
                  <li key={p.external_id}>
                    {p.image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.image_url} alt="" loading="lazy" />
                    ) : (
                      <span className={s.noImage} />
                    )}
                    <div className={s.productText}>
                      <strong>{p.title}</strong>
                      <span className={s.muted}>
                        {p.price === null ? "No price" : `${p.price.toFixed(2)} ${p.currency}`}, {p.in_stock ? "in stock" : "sold out"}
                        {!p.ready && ", being prepared"}
                      </span>
                    </div>
                    <span className={s.actions}>
                      <button className={s.link} onClick={() => edit(p)}>
                        Edit<span className={s.srOnly}> {p.title}</span>
                      </button>
                      <button
                        className={s.link}
                        disabled={busy}
                        onClick={() =>
                          window.confirm(`Delete "${p.title}"?`) &&
                          void run(() => api("products", "DELETE", { external_id: p.external_id }))
                        }
                      >
                        Delete<span className={s.srOnly}> {p.title}</span>
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
              {listing.pages > 1 && (
                <div className={s.actions}>
                  <button className={s.secondary} disabled={page <= 1} onClick={() => setPage(page - 1)}>
                    Previous
                  </button>
                  <span>
                    Page {page} of {listing.pages}
                  </span>
                  <button className={s.secondary} disabled={page >= listing.pages} onClick={() => setPage(page + 1)}>
                    Next
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}
    </>
  );
}
