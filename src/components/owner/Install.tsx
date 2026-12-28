"use client";

import { useEffect, useRef, useState } from "react";
import s from "./owner.module.css";

const escapeAttr = (t: string) => t.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export default function Install({ publicKey }: { publicKey: string }) {
  const [origin, setOrigin] = useState("");
  const [title, setTitle] = useState("Ask us anything");
  const [copied, setCopied] = useState("");
  const code = useRef<HTMLTextAreaElement>(null);
  useEffect(() => setOrigin(window.location.origin), []);

  const snippet = `<script src="${origin}/widget.js" data-public-key="${publicKey}" data-title="${escapeAttr(title || "Ask us anything")}" defer></script>`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied("Copied");
    } catch {
      code.current?.select();
      setCopied("Press Ctrl+C or Cmd+C to copy");
    }
  }

  return (
    <>
      <section className={s.panel}>
        <h2 className={s.h2}>Your chat widget</h2>
        <label className={s.field}>
          Title shown at the top of the chat
          <input
            value={title}
            maxLength={60}
            onChange={(e) => {
              setTitle(e.target.value);
              setCopied("");
            }}
          />
        </label>
        <label className={s.field}>
          Code for your website <span className={s.hint}>It is safe to be public. It can only ask questions, never change your shop.</span>
          <textarea ref={code} className={s.code} readOnly rows={4} value={snippet} spellCheck={false} />
        </label>
        <div className={s.actions}>
          <button className={s.primary} onClick={copy}>
            Copy code
          </button>
          <a className={s.secondary} href={`/dashboard/preview?title=${encodeURIComponent(title)}`} target="_blank" rel="noopener">
            Try it on a sample page
          </a>
          <span role="status">{copied}</span>
        </div>
      </section>
      <section className={s.panel}>
        <h2 className={s.h2}>Where to paste it</h2>
        <h3 className={s.h3}>Shopify</h3>
        <ol className={s.steps}>
          <li>In your Shopify admin, go to Online Store, then Themes.</li>
          <li>Open the menu (…) next to your current theme and choose Edit code.</li>
          <li>
            Open <code>theme.liquid</code>, paste the code just above <code>&lt;/body&gt;</code> near the bottom, and save.
          </li>
        </ol>
        <h3 className={s.h3}>WooCommerce or WordPress</h3>
        <ol className={s.steps}>
          <li>Install a free plugin that adds code to your site, such as WPCode.</li>
          <li>Open its Header &amp; Footer page, paste the code into the Footer box, and save.</li>
        </ol>
        <h3 className={s.h3}>Any other website</h3>
        <p>
          Paste the code just above <code>&lt;/body&gt;</code> on every page, or send it to the person who looks after your site.
        </p>
      </section>
    </>
  );
}
