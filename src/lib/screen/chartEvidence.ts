import { scoreVerdict } from "./oscillatorScore.ts";
import type { PnCounts } from "./prosCons.ts";

/**
 * The single compact "Chart evidence" line shown above the stock drawer's chart.
 * It combines the four descriptive chart scales into one readable summary;
 * none of these is a second stock status or a buy/sell signal.
 */
export interface ChartEvidenceInput {
  pn: PnCounts | null;
  paGrade?: string | null;
  paScore?: number | null;
  oscillatorScore?: number | null;
  confluenceBullCount?: number | null;
}

const MOMENTUM_LABEL = {
  strong: "Strong",
  bullish: "Bullish",
  neutral: "Neutral",
  bearish: "Bearish",
} as const;

export function formatChartEvidence(input: ChartEvidenceInput): string {
  const parts: string[] = [];
  if (input.pn) {
    const sign = input.pn.tilt >= 0 ? "+" : "−";
    parts.push(`+${input.pn.p} / −${input.pn.n} (tilt ${sign}${Math.abs(input.pn.tilt)})`);
  }
  if (input.paGrade) parts.push(input.paScore != null ? `PA ${input.paGrade} (${input.paScore})` : `PA ${input.paGrade}`);
  if (input.oscillatorScore != null) parts.push(`Momentum ${MOMENTUM_LABEL[scoreVerdict(input.oscillatorScore)]}`);
  if (input.confluenceBullCount != null) parts.push(`${input.confluenceBullCount}/5 scanner families`);
  return parts.length ? parts.join(" · ") : "Not enough history for chart evidence yet";
}
