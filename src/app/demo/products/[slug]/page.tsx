import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatPrice, getDemoStore, specs } from "@/lib/demo-store";
import { AskButtons } from "../../ask";
import styles from "../../demo.module.css";

export const dynamic = "force-dynamic";

type Props = { params: { slug: string } };

async function findProduct(slug: string) {
  const store = await getDemoStore();
  return store?.products.find((p) => p.slug === decodeURIComponent(slug));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const product = await findProduct(params.slug);
  return { title: product?.title ?? "Product not found" };
}

export default async function DemoProductPage({ params }: Props) {
  const product = await findProduct(params.slug);
  if (!product) notFound();

  return (
    <main className={styles.section}>
      <p className={styles.back}>
        <Link href="/demo#gear">All gear</Link>
      </p>
      <div className={styles.detail}>
        {product.image_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={product.image_url} alt="" width={400} height={300} className={styles.detailImg} />
        )}
        <div>
          <h1 className={styles.detailTitle}>{product.title}</h1>
          <p className={styles.detailPrice}>
            {formatPrice(product.price, product.currency)}{" "}
            <span className={product.in_stock ? styles.in : styles.out}>
              {product.in_stock ? "In stock" : "Out of stock"}
            </span>
          </p>
          <p className={styles.detailText}>{product.description}</p>
          <dl className={styles.specs}>
            {specs(product.metadata).map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <h2 className={styles.h3}>Ask about it</h2>
          <AskButtons
            questions={[
              `What is the ${product.title} best for?`,
              product.in_stock
                ? `What goes well with the ${product.title}?`
                : `What could I buy instead of the ${product.title}?`,
              `How long would delivery of the ${product.title} take?`,
            ]}
          />
        </div>
      </div>
    </main>
  );
}
