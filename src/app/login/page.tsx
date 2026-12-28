import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentShop } from "@/lib/owners";
import AuthForm from "@/components/owner/AuthForm";

export const metadata: Metadata = { title: "Sign in | Ask My Store" };
export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (await currentShop()) redirect("/dashboard");
  return <AuthForm mode="login" />;
}
