import type { Metadata } from "next";
import { ResearchScorecardPage } from "@/components/ResearchScorecardPage";

export const metadata: Metadata = {
  title: "Research scorecard — Traders Adda",
  description: "Review frozen, completed-session research calls against fixed-horizon stock and Nifty outcomes.",
};

export default function Page() {
  return <ResearchScorecardPage />;
}
