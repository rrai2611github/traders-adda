import type { Metadata } from "next";
import { PlaybookPage } from "@/components/PlaybookPage";
import { LIVE_RULES } from "@/lib/backtest/tracker";
import { METHODOLOGY } from "@/lib/screen/methodology";

export const metadata: Metadata = {
  title: "How to use Traders Adda",
  description: "The Traders Adda workflow, glossary, methodology and risk information together in one guide.",
};

/** A server page so the strategy text comes from the same `LIVE_RULES` the live strategy check runs on, and cannot drift from it. */
export default function Page() {
  return <PlaybookPage rules={{ name: LIVE_RULES.name, lines: [...LIVE_RULES.lines] }} methodology={METHODOLOGY} />;
}
