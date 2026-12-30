import type { SwingStagesPayload, SwingStageRow } from "@/lib/screen/swingStages";
import { formatPercent, formatPrice } from "../format.ts";
import { escapeHtml } from "./telegram.ts";
import { ALERT_BRAND } from "./brand.ts";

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

const inr = (v: number) => `₹${formatPrice(v)}`;
const pct = (v: number | null) => v == null ? "N/A" : formatPercent(v);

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
      if (row.stage === 2) events.push({ symbol: row.symbol, name: row.name, reason: `Entered Stage 2 (Advancing) — above a rising 30-week average`, row });
      else if (row.stage === 4) events.push({ symbol: row.symbol, name: row.name, reason: `Entered Stage 4 (Declining) — below a falling 30-week average`, row });
      else if (row.stage === 3) events.push({ symbol: row.symbol, name: row.name, reason: `Entered Stage 3 (Topping) — distribution risk`, row });
      else if (row.stage === 1) events.push({ symbol: row.symbol, name: row.name, reason: `Entered Stage 1 (Basing) — base building`, row });
    } else if (!prior.nearPivot && row.nearPivot && (row.stage === 1 || row.stage === 2)) {
      events.push({ symbol: row.symbol, name: row.name, reason: `Near pivot in ${row.stageName} (${pct(row.pivotDistPct)} from pivot ${row.pivot ? inr(row.pivot) : "N/A"})`, row });
    } else if (!prior.breakoutVolume && row.breakoutVolume && row.stage === 2) {
      events.push({ symbol: row.symbol, name: row.name, reason: `Strong weekly volume in Stage 2 (${row.volumeRatio?.toFixed(1) ?? "?"}x average)`, row });
    }
  }
  return { events: events.slice(0, MAX_EVENTS), next };
}

export function buildSwingStageMessage(events: SwingEvent[], payload: SwingStagesPayload, test = false): string {
  const lines = [
    `${test ? "[TEST] " : ""}🔔 <b>${escapeHtml(ALERT_BRAND)} – Swing Stage Alert</b>`,
    `📅 ${escapeHtml(payload.sessionDateKey)} · Weekly stage model · Benchmark ${escapeHtml(payload.benchmark)}`,
    ...events.map((e, i) => {
      const r = e.row;
      return [
        `<b>${i + 1}. ${escapeHtml(r.symbol)}</b> – ${escapeHtml(r.name)} · Price ${inr(r.close)} (${pct(r.changePercent)})`,
        `📌 ${escapeHtml(e.reason)}`,
        `Stage ${r.stage} ${escapeHtml(r.stageName)} · 30-week average ${inr(r.ma30)} · Trend slope ${pct(r.maSlopePct)}`,
        `Pivot ${r.pivot ? inr(r.pivot) : "N/A"} (${pct(r.pivotDistPct)}) · Relative strength ${pct(r.rsMansfield)} · Weekly volume ${r.volumeRatio ? `${r.volumeRatio.toFixed(1)}x` : "N/A"}`,
      ].join("\n");
    }),
    `🔗 <b>Telegram:</b> ${TELEGRAM_CHANNEL}`,
    `🌐 <b>Website:</b> ${WEBSITE}`,
    "<i>Rule-based technical research alert (Weinstein-style stage model approximation), not investment advice. Verify live prices and manage risk.</i>",
  ];
  return lines.join("\n\n");
}
