import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentShop } from "@/lib/owners";
import AuthForm from "@/components/owner/AuthForm";

export const metadata: Metadata = { title: "Set up your shop | Ask My Store" };
export const dynamic = "force-dynamic";

/** Invite links can carry the code: /signup?code=... */
export default async function SignupPage({ searchParams }: { searchParams: { code?: string | string[] } }) {
  if (await currentShop()) redirect("/dashboard");
  const code = typeof searchParams.code === "string" ? searchParams.code : "";
  return <AuthForm mode="signup" inviteCode={code} />;
}
