import type { Metadata } from "next";
import { PlansPage } from "@/components/PlansPage";

export const metadata: Metadata = {
  title: "My Plans · Traders Adda",
  description: "Save trade plans, track trigger/stop/target levels, and review outcomes.",
};

export default function Page() {
  return <PlansPage />;
}
