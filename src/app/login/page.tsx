import type { Metadata } from "next";
import { AuthForm } from "@/components/auth/AuthForm";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sign in · Traders Adda",
  description: "Sign in to the Traders Adda NSE research workspace: scans, trade plans and a rule-based stock assistant.",
};

export default function LoginPage() {
  const googleEnabled = Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim());
  return <AuthForm googleEnabled={googleEnabled} />;
}
