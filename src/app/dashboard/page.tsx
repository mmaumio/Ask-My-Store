import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentShop } from "@/lib/owners";
import Dashboard from "@/components/owner/Dashboard";

export const metadata: Metadata = { title: "Your shop | Ask My Store" };
export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const shop = await currentShop();
  if (!shop) redirect("/login");
  // Only what the page needs. The secret key never leaves the server.
  return (
    <Dashboard
      email={shop.email}
      publicKey={shop.public_key}
      initialShop={{
        name: shop.name,
        website: shop.settings.website ?? "",
        currency: shop.settings.currency ?? "GBP",
      }}
    />
  );
}
