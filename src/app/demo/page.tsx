import Link from "next/link";
import { formatPrice, getDemoStore } from "@/lib/demo-store";
import { AskButtons, AskForm } from "./ask";
import styles from "./demo.module.css";

export const dynamic = "force-dynamic";

export default async function DemoHome() {
  const store = await getDemoStore();

  return (
    <main>
      <section className={styles.hero}>
        <div className={styles.heroInner}>
          <h1 className={styles.h1}>Kit for wet hills and long days</h1>
          <AskForm
            label="Tell us what you need and we'll find it"
            placeholder="Something waterproof for muddy trails"
          />
          <AskButtons
            questions={[
              "Do you have waterproof trail shoes under £100?",
              "Is the Aurora sleeping bag available?",
              "How much is next-day delivery?",
            ]}
          />
        </div>
      </section>

      <section id="gear" className={styles.section}>
        <h2 className={styles.h2}>All gear</h2>
        {store?.products.length ? (
          <ul className={styles.grid}>
            {store.products.map((p) => (
              <li key={p.id}>
                <Link href={`/demo/products/${encodeURIComponent(p.slug)}`} className={styles.product}>
                  {p.image_url && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.image_url} alt="" width={400} height={300} className={styles.productImg} />
                  )}
                  <span className={styles.productTitle}>{p.title}</span>
                  <span className={styles.productMeta}>
                    <span className={styles.price}>{formatPrice(p.price, p.currency)}</span>
                    {!p.in_stock && <span className={styles.out}>Out of stock</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p>
            The demo shop has no products yet. Run <code>npm run seed</code> and set{" "}
            <code>DEMO_PUBLIC_KEY</code> to the public key it prints.
          </p>
        )}
      </section>

      {store && store.policies.length > 0 && (
        <section id="help" className={styles.section}>
          <h2 className={styles.h2}>Delivery, returns and sizing</h2>
          <div className={styles.policies}>
            {store.policies.map((p) => (
              <div key={p.id}>
                <h3 className={styles.h3}>{p.title}</h3>
                <p>{p.content}</p>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
