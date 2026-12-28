import type { Metadata } from "next";
import Script from "next/script";
import { redirect } from "next/navigation";
import { currentShop } from "@/lib/owners";
import s from "@/components/owner/owner.module.css";

export const metadata: Metadata = { title: "Widget preview | Ask My Store" };
export const dynamic = "force-dynamic";

/** A sample page with the owner's real widget on it, to try before installing. */
export default async function PreviewPage({ searchParams }: { searchParams: { title?: string | string[] } }) {
  const shop = await currentShop();
  if (!shop) redirect("/login");
  const title = typeof searchParams.title === "string" && searchParams.title ? searchParams.title.slice(0, 60) : "Ask us anything";
  return (
    <main className={s.page}>
      <section className={s.panel}>
        <h1 className={s.h1}>{shop.name}</h1>
        <p className={s.muted}>
          This is a sample page. Open the chat bubble in the bottom right corner and ask what a customer would ask.
          The answers come from the products and store information you added.
        </p>
        <p>
          <a href="/dashboard">Back to your shop</a>
        </p>
      </section>
      <Script src="/widget.js" data-public-key={shop.public_key} data-title={title} strategy="afterInteractive" />
    </main>
  );
}
