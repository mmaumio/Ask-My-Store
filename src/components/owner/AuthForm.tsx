"use client";

import { useState } from "react";
import { api, message } from "./api";
import s from "./owner.module.css";

export const CURRENCIES = ["GBP", "USD", "EUR", "BDT", "AUD", "CAD", "INR", "AED", "SGD", "NZD", "SEK", "DKK", "NOK", "PLN", "CHF"];

export default function AuthForm({ mode, inviteCode = "" }: { mode: "login" | "signup"; inviteCode?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const signup = mode === "signup";

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(mode, "POST", Object.fromEntries(new FormData(e.currentTarget)));
      window.location.href = "/dashboard";
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  }

  return (
    <main className={s.auth}>
      <p className={s.brand}>Ask My Store</p>
      <h1 className={s.h1}>{signup ? "Set up your shop" : "Sign in to your shop"}</h1>
      <form onSubmit={submit} className={s.panel}>
        {signup && (
          <>
            <label className={s.field}>
              Shop name
              <input name="name" required maxLength={100} autoComplete="organization" />
            </label>
            <label className={s.field}>
              Website address <span className={s.hint}>Used to link products to your shop. You can add it later.</span>
              <input name="website" placeholder="www.yourshop.com" maxLength={300} autoComplete="url" />
            </label>
            <label className={s.field}>
              Currency
              <select name="currency" defaultValue="GBP">
                {CURRENCIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          </>
        )}
        <label className={s.field}>
          Email
          <input name="email" type="email" required autoComplete="email" />
        </label>
        <label className={s.field}>
          Password {signup && <span className={s.hint}>At least 10 characters.</span>}
          <input
            name="password"
            type="password"
            required
            minLength={signup ? 10 : undefined}
            autoComplete={signup ? "new-password" : "current-password"}
          />
        </label>
        {signup && (
          <label className={s.field}>
            Invite code
            <input name="invite_code" required defaultValue={inviteCode} autoComplete="off" />
          </label>
        )}
        {error && (
          <p role="alert" className={s.error}>
            {error}
          </p>
        )}
        <button className={s.primary} disabled={busy}>
          {busy ? "One moment…" : signup ? "Create shop" : "Sign in"}
        </button>
      </form>
      <p className={s.muted}>
        {signup ? (
          <>
            Already have an account? <a href="/login">Sign in</a>
          </>
        ) : (
          <>
            Have an invite code? <a href="/signup">Set up your shop</a>
          </>
        )}
      </p>
    </main>
  );
}
