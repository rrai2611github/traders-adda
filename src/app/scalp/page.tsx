import type { Metadata } from "next";
import { ScalpDesk } from "@/components/scalp/ScalpDesk";

export const metadata: Metadata = {
  title: "Index Scalp Desk — Traders Adda",
  description: "1-minute Nifty and Bank Nifty ATM call, spot and put charts with VWAP, EMA and opening-range setups.",
};

interface ScalpPageProps {
  searchParams: Promise<{ broker?: string; message?: string }>;
}

export default async function Page({ searchParams }: ScalpPageProps) {
  const { broker, message } = await searchParams;
  const notice = broker === "connected" || broker === "error" || broker === "not-configured"
    ? { kind: broker as "connected" | "error" | "not-configured", message: message?.slice(0, 200) }
    : null;
  return <ScalpDesk notice={notice} />;
}
