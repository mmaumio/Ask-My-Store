"use client";

import { useState } from "react";
import { api, message } from "./api";
import { CURRENCIES } from "./AuthForm";
import type { ShopInfo } from "./Dashboard";
import s from "./owner.module.css";

export default function ShopDetails({ shop, onSaved }: { shop: ShopInfo; onSaved: (shop: ShopInfo) => void }) {
  const [draft, setDraft] = useState(shop);
  const [status, setStatus] = useState<{ error: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (change: Partial<ShopInfo>) => {
    setDraft({ ...draft, ...change });
    setStatus(null);
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const saved = await api<ShopInfo>("shop", "PUT", draft);
      setDraft(saved);
      onSaved(saved);
      setStatus({ error: false, text: "Saved. Upload your products again if you changed the website or currency." });
    } catch (err) {
      setStatus({ error: true, text: message(err) });
    }
    setBusy(false);
  }

  return (
    <form onSubmit={save} className={`${s.panel} ${s.narrow}`}>
      <label className={s.field}>
        Shop name <span className={s.hint}>The assistant introduces itself with this name.</span>
        <input value={draft.name} onChange={(e) => set({ name: e.target.value })} required maxLength={100} />
      </label>
      <label className={s.field}>
        Website address <span className={s.hint}>Links products from Shopify and WooCommerce files to your shop.</span>
        <input value={draft.website} onChange={(e) => set({ website: e.target.value })} placeholder="www.yourshop.com" maxLength={300} />
      </label>
      <label className={s.field}>
        Currency <span className={s.hint}>Used when a file doesn&apos;t say which currency its prices are in.</span>
        <select value={draft.currency} onChange={(e) => set({ currency: e.target.value })}>
          {Array.from(new Set([...CURRENCIES, shop.currency])).map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      {status && (
        <p role={status.error ? "alert" : "status"} className={status.error ? s.error : s.success}>
          {status.text}
        </p>
      )}
      <button className={s.primary} disabled={busy}>
        {busy ? "Saving…" : "Save shop details"}
      </button>
    </form>
  );
}
