import type { ScanRow } from "../../hooks/useScreenScan.ts";
import { horizonBuySignal, type BuyHorizon, type HorizonSignal } from "./horizonSignal.ts";
import { TRADE_STATUS, type TradeStatusKey } from "./tradeStatus.ts";

/** Time-horizon labels. Never abbreviate these to "Short" — that reads as short-selling. */
export const HORIZON_LABELS: Record<BuyHorizon, string> = {
  short: "Short term",
  mid: "Mid term",
  long: "Long term",
};

export const HORIZON_ORDER: readonly BuyHorizon[] = ["short", "mid", "long"];

export interface HorizonSummary {
  horizon: BuyHorizon;
  label: string;
  key: Exclude<TradeStatusKey, "short-ready">;
  emoji: string;
  statusLabel: string;
  passed: number;
  total: number;
  failed: string[];
}

/** One status per holding period from the exact same rules as the stock drawer. */
export function horizonSummaries(row: ScanRow, breadthPercent: number | null): HorizonSummary[] {
  return HORIZON_ORDER.map((horizon) => {
    const signal: HorizonSignal = horizonBuySignal(row, horizon, breadthPercent);
    const key = signal.status.key;
    return {
      horizon,
      label: HORIZON_LABELS[horizon],
      key,
      emoji: TRADE_STATUS[key].emoji,
      statusLabel: TRADE_STATUS[key].label,
      passed: signal.status.passed,
      total: signal.status.total,
      failed: signal.status.failed,
    };
  });
}

/** Compact descriptive summary, e.g. "Short term ⚪ Avoid (7/9) · Mid term ⚪ Avoid (6/9)". */
export function horizonSummaryLine(summaries: readonly HorizonSummary[]): string {
  return summaries.map((s) => `${s.label} ${s.emoji} ${s.statusLabel} (${s.passed}/${s.total})`).join(" · ");
}
