import type { Metadata } from "next";
import { Barlow, Barlow_Condensed } from "next/font/google";
import Link from "next/link";
import Script from "next/script";
import { DEMO_PUBLIC_KEY } from "@/lib/demo";
import styles from "./demo.module.css";

const body = Barlow({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-body" });
const display = Barlow_Condensed({ subsets: ["latin"], weight: ["600", "700"], variable: "--font-display" });

export const metadata: Metadata = {
  title: { default: "Demo Outdoor Co", template: "%s | Demo Outdoor Co" },
  description: "A demo shop with the Ask My Store assistant built in. Ask it about products, prices, stock and delivery.",
};

export default function DemoLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`${styles.shop} ${body.variable} ${display.variable}`}>
      <p className={styles.notice}>
        This is a demo shop for Ask My Store. The assistant is real, but nothing here is for sale.
      </p>
      <header className={styles.header}>
        <Link href="/demo" className={styles.wordmark}>
          Demo Outdoor Co
        </Link>
        <nav className={styles.nav} aria-label="Main">
          <Link href="/demo#gear">Gear</Link>
          <Link href="/demo#help">Delivery and returns</Link>
        </nav>
      </header>
      {children}
      <footer className={styles.footer}>
        <p>
          The chat on this page is the Ask My Store widget, added with one line of code. It answers only
          from this shop&apos;s own products and policies.
        </p>
        <p className={styles.footerLinks}>
          <a href="/">See the answer stream live</a>
          <a href="https://github.com/mmaumio/ask-my-store">Read the code</a>
        </p>
      </footer>
      <Script
        src="/widget.js?v=2"
        data-public-key={DEMO_PUBLIC_KEY}
        data-title="Ask Demo Outdoor Co"
        data-color="#12302f"
        strategy="afterInteractive"
      />
    </div>
  );
}
