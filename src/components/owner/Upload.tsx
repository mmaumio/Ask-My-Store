"use client";

import { useMemo, useRef, useState } from "react";
import { detectFormat, FIELDS, guessMapping, readProducts, splitHeader, type FileFormat, type Mapping } from "@/lib/importer";
import { MAX_FILE_MB, readTable } from "@/lib/readFile";
import { MAX_PRODUCTS_PER_SHOP, UPLOAD_BATCH } from "@/lib/schemas";
import { api, count, message } from "./api";
import type { ShopInfo } from "./Dashboard";
import s from "./owner.module.css";

type Loaded = { name: string; format: FileFormat; headers: string[]; rows: string[][] };
type Saved = { added: number; updated: number; unchanged: number };

const FORMAT_NAMES: Record<FileFormat, string> = {
  shopify: "Shopify product export",
  woocommerce: "WooCommerce product export",
  spreadsheet: "Spreadsheet",
};

export default function Upload({ shop, hasProducts, onSaved }: { shop: ShopInfo; hasProducts: boolean; onSaved: () => void }) {
  const [file, setFile] = useState<Loaded | null>(null);
  const [mapping, setMapping] = useState<Mapping>({ extras: [] });
  const [removeMissing, setRemoveMissing] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const result = useMemo(() => (file ? readProducts({ ...file, shop, mapping }) : null), [file, shop, mapping]);

  async function open(chosen: File | undefined) {
    if (!chosen) return;
    setError("");
    setDone("");
    setRemoveMissing(false);
    try {
      const { headers, rows } = splitHeader(await readTable(chosen));
      if (rows.length === 0) throw new Error("This file has no products in it. The first row should hold the column names.");
      setMapping(guessMapping(headers));
      setFile({ name: chosen.name, format: detectFormat(headers), headers, rows });
    } catch (err) {
      setError(message(err));
    }
    if (input.current) input.current.value = "";
  }

  async function upload() {
    if (!result) return;
    const { products } = result;
    const total: Saved = { added: 0, updated: 0, unchanged: 0 };
    setError("");
    setProgress(0);
    try {
      for (let i = 0; i < products.length; i += UPLOAD_BATCH) {
        const saved = await api<Saved>("products", "POST", { products: products.slice(i, i + UPLOAD_BATCH) });
        total.added += saved.added;
        total.updated += saved.updated;
        total.unchanged += saved.unchanged;
        setProgress(Math.min(products.length, i + UPLOAD_BATCH));
      }
      let removed = 0;
      if (removeMissing) {
        removed = (await api<{ deleted: number }>("products", "DELETE", { keep: products.map((p) => p.external_id) })).deleted;
      }
      setDone(
        `Upload finished: ${total.added} added, ${total.updated} updated, ${total.unchanged} unchanged${removeMissing ? `, ${removed} removed` : ""}.`
      );
      setFile(null);
    } catch (err) {
      const sent = total.added + total.updated + total.unchanged;
      setError(`${message(err)}${sent ? ` ${count(sent, "product")} had already been saved, and it is safe to upload the file again.` : ""}`);
    }
    setProgress(null);
    onSaved();
  }

  const errorLine = error && (
    <p role="alert" className={s.error}>
      {error}
    </p>
  );

  if (!file || !result) {
    return (
      <section
        className={`${s.panel} ${s.drop} ${dragging ? s.dragging : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void open(e.dataTransfer.files[0]);
        }}
      >
        <h2 className={s.h2}>{hasProducts ? "Update your products from a file" : "Upload your products"}</h2>
        <p>Drop a file here, or choose one from your computer. Excel and CSV files work, up to {MAX_FILE_MB} MB.</p>
        <div className={s.actions}>
          <label className={s.primary}>
            Choose a file
            <input
              ref={input}
              className={s.srOnly}
              type="file"
              accept=".csv,.xlsx,.tsv,.txt,text/csv"
              onChange={(e) => void open(e.target.files?.[0])}
            />
          </label>
          <a href="/product-template.csv" download>
            Download an example spreadsheet
          </a>
        </div>
        {errorLine}
        {done && (
          <p role="status" className={s.success}>
            {done}
          </p>
        )}
        <details>
          <summary>How to get this file from Shopify or WooCommerce</summary>
          <p>
            <strong>Shopify:</strong> in your admin, open Products, choose Export, select All products and the CSV option for Excel.
          </p>
          <p>
            <strong>WooCommerce:</strong> in WordPress, open Products, choose Export at the top, then Generate CSV.
          </p>
        </details>
      </section>
    );
  }

  const { products, skipped, warnings } = result;
  const tooMany = products.length > MAX_PRODUCTS_PER_SHOP;
  const uploading = progress !== null;
  const mapped = new Set(FIELDS.map((f) => mapping[f.key]));
  const extraColumns = file.headers.map((h, i) => ({ h, i })).filter(({ h, i }) => h && !mapped.has(i));

  return (
    <section className={s.panel}>
      <h2 className={s.h2}>Check before uploading</h2>
      <p>
        {FORMAT_NAMES[file.format]}, {file.name}. <strong>{count(products.length, "product")} ready to upload.</strong>
      </p>

      {file.format === "spreadsheet" && (
        <fieldset className={s.mapping} disabled={uploading}>
          <legend>Which column is which?</legend>
          {FIELDS.map((f) => (
            <label key={f.key} className={s.field}>
              {f.label}
              {"required" in f && " (needed)"}
              <select
                value={mapping[f.key] ?? ""}
                onChange={(e) => {
                  const at = e.target.value === "" ? undefined : Number(e.target.value);
                  setMapping({ ...mapping, [f.key]: at, extras: mapping.extras.filter((x) => x !== at) });
                }}
              >
                <option value="">Not in this file</option>
                {file.headers.map((h, i) => (
                  <option key={i} value={i}>
                    {h || `Column ${i + 1}`}
                  </option>
                ))}
              </select>
            </label>
          ))}
          {extraColumns.length > 0 && (
            <div className={s.extras}>
              <p>Other columns the assistant may tell shoppers about. Leave out private ones, such as cost prices.</p>
              {extraColumns.map(({ h, i }) => (
                <label key={i} className={s.check}>
                  <input
                    type="checkbox"
                    checked={mapping.extras.includes(i)}
                    onChange={(e) =>
                      setMapping({ ...mapping, extras: e.target.checked ? [...mapping.extras, i] : mapping.extras.filter((x) => x !== i) })
                    }
                  />
                  {h}
                </label>
              ))}
            </div>
          )}
        </fieldset>
      )}

      {warnings.map((w) => (
        <p key={w} className={s.notice}>
          {w}
        </p>
      ))}
      {skipped.map((k) => (
        <details key={k.reason} className={s.notice}>
          <summary>
            {count(k.titles.length, "row")} left out: {k.reason}
          </summary>
          <p>
            {k.titles.slice(0, 50).join(", ")}
            {k.titles.length > 50 && ` and ${k.titles.length - 50} more`}
          </p>
        </details>
      ))}

      {products.length > 0 && (
        <div className={s.tableWrap}>
          <table className={s.table}>
            <caption>First {Math.min(5, products.length)} products, as shoppers will hear about them</caption>
            <thead>
              <tr>
                <th>Product</th>
                <th>Price</th>
                <th>Stock</th>
                <th>Description</th>
              </tr>
            </thead>
            <tbody>
              {products.slice(0, 5).map((p) => (
                <tr key={p.external_id}>
                  <td>{p.title}</td>
                  <td>{p.price === undefined ? "None" : `${p.price.toFixed(2)} ${p.currency}`}</td>
                  <td>{p.in_stock ? "In stock" : "Sold out"}</td>
                  <td>{(p.description ?? "").slice(0, 90) || "None"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {hasProducts && products.length > 0 && (
        <label className={s.check}>
          <input type="checkbox" checked={removeMissing} disabled={uploading} onChange={(e) => setRemoveMissing(e.target.checked)} />
          This file is my whole catalogue. Remove products that aren&apos;t in it.
        </label>
      )}
      {tooMany && (
        <p role="alert" className={s.error}>
          A shop can hold up to {MAX_PRODUCTS_PER_SHOP.toLocaleString("en")} products for now. Remove some rows and choose the file again.
        </p>
      )}
      {errorLine}
      <div className={s.actions}>
        <button className={s.primary} onClick={upload} disabled={uploading || tooMany || products.length === 0}>
          {uploading ? `Uploading ${progress} of ${products.length}…` : `Upload ${count(products.length, "product")}`}
        </button>
        <button
          className={s.secondary}
          disabled={uploading}
          onClick={() => {
            setFile(null);
            setError("");
          }}
        >
          Choose another file
        </button>
      </div>
    </section>
  );
}
