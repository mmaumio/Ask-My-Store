"use client";

import { useEffect, useState } from "react";
import type { POLICY_KINDS } from "@/lib/schemas";
import { api, message } from "./api";
import s from "./owner.module.css";

type Kind = (typeof POLICY_KINDS)[number];
type Policy = { id?: string; kind: Kind; title: string; content: string };

const KINDS: { kind: Kind; label: string; title: string; hint: string }[] = [
  { kind: "shipping", label: "Delivery", title: "Delivery", hint: "Where you deliver, what it costs and how long it takes." },
  { kind: "returns", label: "Returns", title: "Returns and refunds", hint: "How long customers have, who pays and when refunds arrive." },
  { kind: "sizing", label: "Sizing", title: "Size guide", hint: "How your sizes fit, with measurements if you have them." },
  { kind: "faq", label: "Common question", title: "", hint: "Use the question as the title and write the answer below." },
  { kind: "other", label: "Something else", title: "", hint: "Opening hours, contact details, gift wrapping and so on." },
];

export default function Policies() {
  const [policies, setPolicies] = useState<Policy[] | null>(null);
  const [draft, setDraft] = useState<Policy | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      setPolicies((await api<{ policies: Policy[] }>("policies")).policies);
    } catch (err) {
      setError(message(err));
    }
  }
  useEffect(() => void load(), []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("policies", "POST", draft);
      setDraft(null);
      await load();
    } catch (err) {
      setError(message(err));
    }
    setBusy(false);
  }

  async function remove(p: Policy) {
    if (!window.confirm(`Delete "${p.title}"? The assistant will stop using it straight away.`)) return;
    setError("");
    try {
      await api("policies", "DELETE", { id: p.id });
      await load();
    } catch (err) {
      setError(message(err));
    }
  }

  const errorLine = error && (
    <p role="alert" className={s.error}>
      {error}
    </p>
  );

  if (draft) {
    const kind = KINDS.find((k) => k.kind === draft.kind)!;
    return (
      <form onSubmit={save} className={s.panel}>
        <h2 className={s.h2}>{draft.id ? "Edit store information" : `Add: ${kind.label}`}</h2>
        <label className={s.field}>
          Title
          <input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} required maxLength={200} />
        </label>
        <label className={s.field}>
          Details <span className={s.hint}>{kind.hint}</span>
          <textarea rows={10} value={draft.content} onChange={(e) => setDraft({ ...draft, content: e.target.value })} required maxLength={8000} />
        </label>
        {errorLine}
        <div className={s.actions}>
          <button className={s.primary} disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </button>
          <button
            type="button"
            className={s.secondary}
            onClick={() => {
              setDraft(null);
              setError("");
            }}
          >
            Cancel
          </button>
        </div>
      </form>
    );
  }

  return (
    <>
      <section className={s.panel}>
        <h2 className={s.h2}>What should the assistant know about your shop?</h2>
        <p className={s.muted}>Copy the text from your website&apos;s delivery and returns pages, or write it in your own words.</p>
        <div className={s.actions}>
          {KINDS.map((k) => (
            <button key={k.kind} className={s.secondary} onClick={() => setDraft({ kind: k.kind, title: k.title, content: "" })}>
              Add {k.label.toLowerCase()}
            </button>
          ))}
        </div>
      </section>
      {errorLine}
      {policies?.length === 0 && <p className={s.muted}>Nothing added yet. Delivery and returns are what shoppers ask about most.</p>}
      {policies?.map((p) => (
        <section key={p.id} className={s.panel}>
          <div className={s.row}>
            <h3 className={s.h3}>{p.title}</h3>
            <span className={s.actions}>
              <button className={s.link} onClick={() => setDraft(p)}>
                Edit<span className={s.srOnly}> {p.title}</span>
              </button>
              <button className={s.link} onClick={() => remove(p)}>
                Delete<span className={s.srOnly}> {p.title}</span>
              </button>
            </span>
          </div>
          <p className={s.excerpt}>{p.content}</p>
        </section>
      ))}
    </>
  );
}
