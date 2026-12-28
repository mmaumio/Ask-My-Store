"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Shop } from "@/lib/importer";
import { api, count, message } from "./api";
import Install from "./Install";
import Policies from "./Policies";
import Products from "./Products";
import ShopDetails from "./ShopDetails";
import s from "./owner.module.css";

export type ShopInfo = Shop & { name: string };

const TABS = [
  { id: "products", label: "Products" },
  { id: "information", label: "Store information" },
  { id: "install", label: "Add to your website" },
  { id: "details", label: "Shop details" },
] as const;
type Tab = (typeof TABS)[number]["id"];

const BUSY_WAIT_MS = 30_000;
const MAX_BUSY = 5;

/**
 * Prepares uploaded products for search, a few at a time, for as long as the
 * page is open. Whatever is left is finished by the nightly job.
 */
function usePreparation() {
  const [pending, setPending] = useState(0);
  const [state, setState] = useState<"idle" | "working" | "waiting" | "paused">("idle");
  const running = useRef(false);

  const start = useCallback(async (known: number) => {
    setPending(known);
    if (known === 0 || running.current) return;
    running.current = true;
    let busyInARow = 0;
    for (;;) {
      setState("working");
      let busy = true;
      try {
        const res = await api<{ busy: boolean; pending: number }>("process", "POST");
        setPending(res.pending);
        if (res.pending === 0) {
          setState("idle");
          break;
        }
        busy = res.busy;
      } catch {
        // Treat a dropped connection like a busy service and try again.
      }
      busyInARow = busy ? busyInARow + 1 : 0;
      if (busyInARow >= MAX_BUSY) {
        setState("paused");
        break;
      }
      if (busy) {
        setState("waiting");
        await new Promise((resolve) => setTimeout(resolve, BUSY_WAIT_MS));
      }
    }
    running.current = false;
  }, []);

  return { pending, state, start };
}

export default function Dashboard({ email, publicKey, initialShop }: { email: string; publicKey: string; initialShop: ShopInfo }) {
  const [tab, setTab] = useState<Tab>("products");
  const [shop, setShop] = useState(initialShop);
  const [error, setError] = useState("");
  const { pending, state, start } = usePreparation();

  useEffect(() => {
    const fromHash = () => {
      const id = window.location.hash.slice(1);
      if (TABS.some((t) => t.id === id)) setTab(id as Tab);
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, []);

  async function signOut() {
    try {
      await api("logout", "POST");
      window.location.href = "/login";
    } catch (err) {
      setError(message(err));
    }
  }

  return (
    <main className={s.page}>
      <header className={s.header}>
        <div>
          <p className={s.brand}>Ask My Store</p>
          <h1 className={s.h1}>{shop.name}</h1>
        </div>
        <div className={s.account}>
          <span className={s.muted}>{email}</span>
          <button className={s.link} onClick={signOut}>
            Sign out
          </button>
        </div>
      </header>
      {error && (
        <p role="alert" className={s.error}>
          {error}
        </p>
      )}

      <nav className={s.tabs} aria-label="Shop sections">
        {TABS.map((t) => (
          <a key={t.id} href={`#${t.id}`} aria-current={tab === t.id ? "page" : undefined}>
            {t.label}
          </a>
        ))}
      </nav>

      {pending > 0 && (
        <p role="status" className={s.notice}>
          {state === "paused"
            ? `${count(pending, "product")} still to prepare. The assistant has reached its limit for now, so the rest will be prepared overnight. You can close this page.`
            : `Preparing your products so the assistant can find them: ${count(pending, "product")} to go. ${
                state === "waiting" ? "The assistant is busy, so this continues in a moment. " : ""
              }Keep this page open to finish sooner.`}
        </p>
      )}

      {/* Hidden rather than removed, so an upload in progress survives a change of tab. */}
      <div hidden={tab !== "products"}>
        <Products shop={shop} pending={pending} onPending={start} />
      </div>
      <div hidden={tab !== "information"}>
        <Policies />
      </div>
      <div hidden={tab !== "install"}>
        <Install publicKey={publicKey} />
      </div>
      <div hidden={tab !== "details"}>
        <ShopDetails shop={shop} onSaved={setShop} />
      </div>
    </main>
  );
}
