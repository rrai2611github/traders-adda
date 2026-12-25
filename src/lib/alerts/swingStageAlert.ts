import type { SwingStagesPayload, SwingStageRow } from "@/lib/screen/swingStages";
import { escapeHtml } from "./telegram";
import { ALERT_BRAND } from "./brand";

const TELEGRAM_CHANNEL = "https://t.me/TradersAddaByRR";
const WEBSITE = "https://traderspro.trade/";
const MAX_EVENTS = 10;

export interface SwingTracked {
  stage: number;
  nearPivot: boolean;
  breakoutVolume: boolean;
  pivot: number | null;
  sessionDateKey: string;
}

export interface SwingEvent {
  symbol: string;
  name: string;
  reason: string;
  row: SwingStageRow;
}

const inr = (v: number) => `?${v.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const pct = (v: number | null) => v == null ? "N/A" : `${v > 0 ? "+" : ""}${v.toFixed(2)}%`;

export function evaluateSwingStageChanges(payload: SwingStagesPayload, prev: Record<string, SwingTracked>, options: { includeBaseline?: boolean } = {}) {
  const baseline = Object.keys(prev).length === 0 && !options.includeBaseline;
  const next: Record<string, SwingTracked> = {};
  const events: SwingEvent[] = [];
  // Only alert on actionable stages/states to reduce noise.
  for (const row of payload.rows) {
    const cur: SwingTracked = { stage: row.stage, nearPivot: row.nearPivot, breakoutVolume: row.breakoutVolume, pivot: row.pivot, sessionDateKey: payload.sessionDateKey };
    next[row.symbol] = cur;
    const prior = prev[row.symbol];
    if (!prior || baseline) continue;
    if (prior.stage !== row.stage) {
      if (row.stage === 2) events.push({ symbol: row.symbol, name: row.name, reason: `Entered Stage 2 (Advancing) - price above rising 30W MA`, row });
      else if (row.stage === 4) events.push({ symbol: row.symbol, name: row.name, reason: `Entered Stage 4 (Declining) - below falling 30W MA`, row });
      else if (row.stage === 3) events.push({ symbol: row.symbol, name: row.name, reason: `Entered Stage 3 (Topping/Distribution risk)`, row });
      else if (row.stage === 1) events.push({ symbol: row.symbol, name: row.name, reason: `Entered Stage 1 (Basing)`, row });
    } else if (!prior.nearPivot && row.nearPivot && (row.stage === 1 || row.stage === 2)) {
      events.push({ symbol: row.symbol, name: row.name, reason: `Near pivot in ${row.stageName} (${pct(row.pivotDistPct)} from pivot ${row.pivot ? inr(row.pivot) : ""})`, row });
    } else if (!prior.breakoutVolume && row.breakoutVolume && row.stage === 2) {
      events.push({ symbol: row.symbol, name: row.name, reason: `Volume breakout signal in Stage 2 (weekly volume ${row.volumeRatio?.toFixed(2) ?? "?"}x avg)`, row });
    }
  }
  return { events: events.slice(0, MAX_EVENTS), next };
}

export function buildSwingStageMessage(events: SwingEvent[], payload: SwingStagesPayload, test = false): string {
  const lines = [
    `${test ? "[TEST] " : ""}?? <b>${escapeHtml(ALERT_BRAND)} - Swing Stage Alert</b>`,
    `?? ${escapeHtml(payload.sessionDateKey)} | Benchmark ${escapeHtml(payload.benchmark)} | Weekly 30W MA stage model`,
    ...events.map((e, i) => {
      const r = e.row;
      return [
        `<b>${i + 1}. ${escapeHtml(r.symbol)}</b> - ${escapeHtml(r.name)}`,
        `?? ${escapeHtml(e.reason)}`,
        `Price ${inr(r.close)} (${pct(r.changePercent)}) | Stage ${r.stage} ${escapeHtml(r.stageName)} | MA30 ${inr(r.ma30)} | Slope ${pct(r.maSlopePct)}`,
        `Pivot ${r.pivot ? inr(r.pivot) : "N/A"} (${pct(r.pivotDistPct)}) | Mansfield RS ${pct(r.rsMansfield)} | Vol ${r.volumeRatio ? `${r.volumeRatio.toFixed(2)}x` : "N/A"}`,
      ].join("\n");
    }),
    `?? <b>Telegram:</b> ${TELEGRAM_CHANNEL}`,
    `?? <b>Website:</b> ${WEBSITE}`,
    "<i>Rule-based technical research alert (Weinstein-style stage model approximation), not investment advice. Verify live prices and manage risk.</i>",
  ];
  return lines.join("\n\n");
}
