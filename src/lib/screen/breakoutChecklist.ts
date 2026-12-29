import type { Candle } from "../market/types.ts";
import { READY_RULES } from "./readyToRun.ts";
import { SETUP_BREADTH_MIN } from "./setupGate.ts";
import { STAGE2_BASE_RULES } from "./stage2Bases.ts";

/**
 * "Is this breakout valid?" — a descriptive checklist about the latest completed daily close,
 * using Traders Adda's own measured values and existing thresholds. Not a signal and not a new rule.
 *
 * Thresholds that come from our code:
 * - breakout volume ≥ 1.5× the 50-session average (STAGE2_BASE_RULES.confirmVolumeRatio)
 * - quiet base volume ≤ 0.9× (READY_RULES.dryUpAt)
 * - market breadth ≥ 35% (SETUP_BREADTH_MIN), context only
 * The top-half-of-the-day close is a descriptive check (from the educational graphic), not part of our tested rules.
 * Our walk-forward test (scripts/backtest-stage2-bases.mjs) found volume-confirmed breakouts roughly breakeven after
 * costs and no depth cutoff with an edge, so no win rate or "real breakout" verdict is claimed here.
 */
export type BreakoutCheckState = "pass" | "fail" | "na";

export interface BreakoutCheck {
  key: "pivot" | "volume" | "close-position" | "quiet-base";
  label: string;
  state: BreakoutCheckState;
  detail: string;
}

export interface BreakoutChecklist {
  items: BreakoutCheck[];
  /** How many of the four checks did not pass on the latest close. */
  failed: number;
  /** How many could not be checked with the available data. */
  unavailable: number;
  headline: string;
  /** Base depth and market breadth shown as context, never as a pass/fail rule. */
  context: string[];
  /** Latest session's volume against its 50-session average, when measurable. */
  volumeRatio: number | null;
  /** Where the close sat within the day's high-low range, 0 = low, 1 = high. */
  closeInRange: number | null;
}

export interface BreakoutChecklistInput {
  /** Completed daily sessions only, oldest first. */
  candles: ReadonlyArray<Candle>;
  /** Measured pivot / base high from the scan; null when unavailable. */
  pivotPrice?: number | null;
  /** Base late-half vs early-half volume ratio from the scan; null when unavailable. */
  dry?: number | null;
  /** Base depth in percent, for the descriptive note. */
  baseDepth?: number | null;
  /** Share of liquid stocks above their 50-day average, percent. */
  breadth50?: number | null;
}

const pct = (v: number, d = 1) => `${v.toFixed(d)}%`;

export function breakoutChecklist(input: BreakoutChecklistInput): BreakoutChecklist | null {
  const { candles, pivotPrice, dry, baseDepth, breadth50 } = input;
  const i = candles.length - 1;
  if (i < 20) return null;
  const last = candles[i];
  const window = STAGE2_BASE_RULES.volumeAverageSessions;
  const items: BreakoutCheck[] = [];

  // 1. Closed above the pivot.
  const pivot = pivotPrice != null && pivotPrice > 0 ? pivotPrice : null;
  if (pivot == null) {
    items.push({ key: "pivot", label: "Closed above the pivot", state: "na", detail: "No measured pivot for this stock yet." });
  } else {
    const above = last.close > pivot;
    const diff = ((last.close - pivot) / pivot) * 100;
    items.push({
      key: "pivot", label: "Closed above the pivot", state: above ? "pass" : "fail",
      detail: `Close ₹${last.close.toFixed(2)} vs pivot ₹${pivot.toFixed(2)} (${diff >= 0 ? "+" : "−"}${pct(Math.abs(diff))}).`,
    });
  }

  // 2. Volume well above average — our existing 1.5× / 50-session breakout confirmation rule.
  let volumeRatio: number | null = null;
  if (i >= 20) {
    const prior = candles.slice(Math.max(0, i - window), i);
    const avg = prior.reduce((sum, c) => sum + c.volume, 0) / Math.max(1, prior.length);
    volumeRatio = avg > 0 ? last.volume / avg : null;
  }
  const minVol = STAGE2_BASE_RULES.confirmVolumeRatio;
  items.push({
    key: "volume", label: `Volume at least ${minVol}× average`,
    state: volumeRatio == null ? "na" : volumeRatio >= minVol ? "pass" : "fail",
    detail: volumeRatio == null ? "No 50-session average volume available."
      : `${volumeRatio.toFixed(1)}× the ${window}-session average (needs ${minVol}×).`,
  });

  // 3. Closed in the top half of the day's range — descriptive only, not one of our tested rules.
  const range = last.high - last.low;
  const closeInRange = range > 0 ? (last.close - last.low) / range : null;
  items.push({
    key: "close-position", label: "Closed in the top half of the day's range",
    state: closeInRange == null ? "na" : closeInRange >= 0.5 ? "pass" : "fail",
    detail: closeInRange == null ? "No intraday high-low range on the last candle."
      : `Closed at ${Math.round(closeInRange * 100)}% of the day's range (0% = low, 100% = high).`,
  });

  // 4. Quiet volume in the base — our existing dry-up threshold.
  const quietAt = READY_RULES.dryUpAt;
  items.push({
    key: "quiet-base", label: `Quiet volume in the base (≤ ${quietAt}×)`,
    state: dry == null ? "na" : dry <= quietAt ? "pass" : "fail",
    detail: dry == null ? "Base volume dry-up is not measured for this stock."
      : `${dry.toFixed(2)}× early-base volume (quiet at ≤ ${quietAt}×).`,
  });

  const failed = items.filter((x) => x.state === "fail").length;
  const unavailable = items.filter((x) => x.state === "na").length;
  const headline = unavailable > 0
    ? `Only ${4 - unavailable} of 4 checks could be measured. Any one missing? Wait.`
    : failed === 0
      ? "All four checks line up on the last completed close."
      : `${failed} of 4 checks did not line up on the last completed close. Any one missing? Wait.`;

  const context: string[] = [];
  if (baseDepth != null && baseDepth > 0) context.push(`Base depth is ${pct(baseDepth)}; our tests did not find an 8% depth cutoff that helps.`);
  if (breadth50 == null) context.push("Market breadth is not available yet.");
  else context.push(breadth50 >= SETUP_BREADTH_MIN
    ? `${pct(breadth50, 0)} of liquid stocks are above their 50-day average (our market check needs ${SETUP_BREADTH_MIN}%).`
    : `${pct(breadth50, 0)} of liquid stocks are above their 50-day average, under our ${SETUP_BREADTH_MIN}% market check — breakouts are harder in a weak market.`);

  return { items, failed, unavailable, headline, context, volumeRatio, closeInRange };
}
