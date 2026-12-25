import type { SectorHeatLine } from "../screen/sectorHeatmap.ts";
import type { EntryState } from "./entryState.ts";
import type { PriceSource } from "./liveOverlay.ts";
import type { BottomedOutPick } from "../screen/bottomedOut.ts";
import { ALERT_SCANNER_KEYS, SCANNERS, type ExtraPick, type ExtraSection, type ScannerKey, type ScannerPayload, type ScannerRow } from "../screen/chartinkScans.ts";
import type { BuyCheckKey, ScannerPlan } from "../screen/buyReady.ts";
import { BUY_READY_RULES } from "../screen/buyReady.ts";
import { HEALTHY_BREADTH_PERCENT } from "../screen/breadth.ts";
import { escapeHtml } from "./telegram.ts";
import { ALERT_BRAND } from "./brand.ts";
import { scannerBuyingStatus } from "../screen/buyingStatus.ts";
import { shortStatusLabel, type TradeStatusKey } from "../screen/tradeStatus.ts";
import { HORIZON_RESEARCH_NOTE } from "../screen/horizonSignal.ts";
import { paBrief, type PaBrief } from "../screen/priceActionRating.ts";
import { EXTRA_SOURCES, extraPickStatus, todaysPicks, type TodaysPick } from "../screen/todaysPicks.ts";
import type { ConfluenceIdea } from "./hourlyConfluence.ts";

export { ALERT_BRAND };

const TELEGRAM_CHANNEL = "https://t.me/TradersAddaByRR";
const WEBSITE = "https://traderspro.trade/";

const pickStatus = (key: TradeStatusKey): PickStatus => (key === "buy-ready" ? "buy" : key === "watch" ? "watch" : "weak");

export interface AlertPick { row: ScannerRow; scanners: ScannerKey[]; }

export interface BacktestLine {
  from: string; to: string; trades: number; winRate: number; avgR: number; costPercent?: number;
  recent?: { from: string; trades: number; avgR: number };
}
/** Below this average gain per trade, the footer says plainly that there is no proven edge. */
export const PROVEN_EDGE_R = 0.1;
const signedR = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(2)}R`;

/** Plain-language backtest summary shared by the Telegram message, the hourly email and the pre-open email. */
export function backtestSentence(bt: BacktestLine): string {
  const cost = bt.costPercent != null ? ` after ${bt.costPercent}% costs` : " after costs";
  const recent = bt.recent ? ` (since ${bt.recent.from}: ${signedR(bt.recent.avgR)} over ${bt.recent.trades.toLocaleString("en-IN")} trades)` : "";
  const verdict = bt.avgR < PROVEN_EDGE_R ? " No proven edge yet: treat these as research ideas and keep position sizes small." : "";
  return `Backtest ${bt.from} → ${bt.to}, Buy ready rules with this T1/T2 exit plan: ${bt.trades.toLocaleString("en-IN")} trades • ${bt.winRate}% winners • avg ${signedR(bt.avgR)} per trade${cost}${recent}.${verdict}`;
}

export function alertPicks(payload: ScannerPayload, level: "buyReady" | "setupReady"): AlertPick[] {
  const bySymbol = new Map<string, AlertPick>();
  for (const key of ALERT_SCANNER_KEYS) {
    for (const row of payload.results[key]) {
      if (!row.readiness[level] || !row.readiness.plan) continue;
      const pick = bySymbol.get(row.symbol);
      if (pick) pick.scanners.push(key); else bySymbol.set(row.symbol, { row, scanners: [key] });
    }
  }
  return [...bySymbol.values()].sort((a, b) => (b.row.rs ?? 0) - (a.row.rs ?? 0) || b.scanners.length - a.scanners.length);
}

const tier = (r: ScannerRow) => (r.readiness.buyReady ? 2 : r.readiness.setupReady ? 1 : 0);
const closeness = (r: ScannerRow) => (tier(r) ? 0 : r.readiness.passed);
export function topScannerPick(rows: ScannerRow[], shown: ReadonlySet<string>): ScannerRow | null {
  const ranked = rows.filter((r) => r.passesFloor && r.readiness.plan).sort((a, b) => tier(b) - tier(a) || closeness(b) - closeness(a) || (b.rs ?? -1) - (a.rs ?? -1));
  if (!ranked.length) return null;
  const best = ranked[0];
  return ranked.find((r) => !shown.has(r.symbol) && tier(r) === tier(best) && closeness(r) === closeness(best)) ?? best;
}

const CHECK_SHORT: Record<BuyCheckKey, string> = { breadth: "breadth", liquid: "liquidity", rs: `RS < ${BUY_READY_RULES.minRs}`, score: `oscillator < ${BUY_READY_RULES.minScore}`, trend: "below 50/200 DMA", notExtended: "extended from 21 EMA", risk: `SL > ${BUY_READY_RULES.maxRiskPercent}%`, pattern: "pattern check" };
const RULE = "━━━━━━━━━━━━━━━━━━";
const inr = (v: number) => `₹${v.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const pct = (v: number, digits = 1) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(digits)}%`;
const dateLabel = (t: number) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric" }).format(t);

/** "SKY GOLD AND DIAMONDS LIMITED" → "Sky Gold And Diamonds". */
export function shortName(name: string): string {
  const trimmed = name.replace(/\s+(limited|ltd\.?)$/i, "").trim();
  if (trimmed !== trimmed.toUpperCase() || !trimmed.includes(" ")) return trimmed;
  return trimmed.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

function statusEmoji(status: "buy-ready" | "watch" | "extended" | "avoid" | "short-ready"): string {
  if (status === "buy-ready") return "🟢 BUY READY";
  if (status === "watch") return "🟡 WATCH";
  if (status === "extended") return "🟠 EXTENDED";
  return "⚪️ AVOID";
}

function scannerRowToPick(row: ScannerRow, source: string): TodaysPick | null {
  if (!row.passesFloor || !row.readiness.plan) return null;
  const key = scannerBuyingStatus(row.readiness).key;
  return { symbol: row.symbol, name: row.name, close: row.close, changePercent: row.changePercent, rs: row.rs, score: row.score, pa: paBrief(row.paRating), status: key === "buy-ready" ? "buy-ready" : "watch", statusLabel: shortStatusLabel(key), sector: row.sector ?? null, note: null, plan: row.readiness.plan, sources: [source] };
}
function extraToPick(pick: ExtraPick, source: string, healthy: boolean): TodaysPick {
  const key = extraPickStatus(pick, healthy);
  return { symbol: pick.symbol, name: pick.name, close: pick.close, changePercent: pick.changePercent, rs: pick.rs, score: pick.score, pa: pick.pa ?? null, status: key === "buy-ready" ? "buy-ready" : "watch", statusLabel: shortStatusLabel(key), note: pick.note, plan: pick.plan, sources: [source] };
}
function rankPicks(candidates: TodaysPick[]): TodaysPick[] {
  const bySymbol = new Map<string, TodaysPick>();
  for (const c of candidates) {
    const seen = bySymbol.get(c.symbol);
    if (seen) { for (const s of c.sources) if (!seen.sources.includes(s)) seen.sources.push(s); if (seen.status !== "buy-ready" && c.status === "buy-ready") bySymbol.set(c.symbol, { ...c, sources: [...new Set([...seen.sources, ...c.sources])] }); }
    else bySymbol.set(c.symbol, { ...c, sources: [...c.sources] });
  }
  return [...bySymbol.values()].sort((a, b) => (a.status === b.status ? 0 : a.status === "buy-ready" ? -1 : 1) || (b.rs ?? -1) - (a.rs ?? -1) || a.symbol.localeCompare(b.symbol));
}
function buildDailyTopPicks(payload: ScannerPayload, healthy: boolean): TodaysPick[] {
  const today = todaysPicks(payload, 5);
  if (today.picks.length > 0) return today.picks.slice(0, 5);
  const candidates: TodaysPick[] = [];
  for (const key of ALERT_SCANNER_KEYS) { const source = SCANNERS[key].menuLabel; for (const row of payload.results[key] ?? []) { const p = scannerRowToPick(row, source); if (p) candidates.push(p); } }
  for (const { key, label } of EXTRA_SOURCES) { const section = payload.extras?.[key]; for (const pick of section?.top ?? []) candidates.push(extraToPick(pick, label, healthy)); }
  return rankPicks(candidates).slice(0, 5);
}
function pickLine(n: number, pick: TodaysPick, healthy: boolean): string {
  const status = statusEmoji(pick.status === "buy-ready" ? (healthy ? "buy-ready" : "watch") : (healthy ? "avoid" : "watch"));
  const pa = pick.pa ? ` | PA: ${pick.pa.score} (${escapeHtml(pick.pa.grade ?? "N/A")})` : "";
  const rs = pick.rs != null ? `RS: ${pick.rs}` : "RS: N/A";
  const num = n === 1 ? "1️⃣" : n === 2 ? "2️⃣" : n === 3 ? "3️⃣" : n === 4 ? "4️⃣" : n === 5 ? "5️⃣" : `${n}.`;
  return [`${num} <b>${escapeHtml(pick.symbol)}</b> – ${escapeHtml(shortName(pick.name))} ${status}`, `💰 CMP: ${inr(pick.close)}${pick.changePercent != null ? ` (${pct(pick.changePercent, 2)})` : ""}`, `📊 ${rs}${pa}`, `▶️ Entry: ${inr(pick.plan.entry)}`, `🛑 SL: ${inr(pick.plan.stop)}`, `🎯 T1: ${inr(pick.plan.target1)} | T2: ${inr(pick.plan.target2)}`].join("\n");
}

/** Telegram HTML message, daily scanner picks in the Traders Adda format. */
export function buildScannerAlert(payload: ScannerPayload, _backtest: BacktestLine | null): string {
  const breadth = payload.breadth.percent;
  const healthy = breadth != null && breadth >= HEALTHY_BREADTH_PERCENT;
  const day = payload.candleTimestamp ? dateLabel(payload.candleTimestamp) : payload.sessionDateKey;
  const today = todaysPicks(payload);
  const top = buildDailyTopPicks(payload, healthy);

  const header = [`📊 <b>TRADERS ADDA – DAILY SCANNER PICKS</b>`, `📅 ${escapeHtml(day)}`, `🔍 NSE Stocks Scanned: ${payload.scanned.toLocaleString("en-IN")}`, ``, `🌡 Market Breadth: ${breadth ?? "N/A"}% – ${healthy ? "HEALTHY 🟢" : "WEAK 🔴"}`].join("\n");
  const summary = healthy
    ? [`✅ <b>BUY-READY SETUPS AVAILABLE</b>`, ``, `${today.buyReadyTotal} stock${today.buyReadyTotal === 1 ? "" : "s"} passed the full checklist across our scanner sources.`].join("\n")
    : [`🚨 <b>NO FRESH BUYS – WAIT & WATCH</b>`, ``, `${today.watchTotal} strong stock${today.watchTotal === 1 ? "" : "s"} ${today.watchTotal === 1 ? "is" : "are"} on our radar, but weak market breadth is preventing fresh buy signals.`].join("\n");
  const picksBlock = top.length ? [`🔎 <b>TOP ${top.length} STOCKS TO TRACK</b>`, ``, ...top.map((p, i) => pickLine(i + 1, p, healthy))].join("\n\n") : `🔎 <b>TOP STOCKS TO TRACK</b>\n\nNo liquid stock with a valid plan was available today.`;

  const first = top[0];
  const viewLines: string[] = [];
  if (first) viewLines.push(healthy && first.status === "buy-ready" ? `☑️ ${escapeHtml(first.symbol)} is buy-ready on the current checklist.` : `☑️ ${escapeHtml(first.symbol)} remains on the watchlist.`);
  if (!healthy) { viewLines.push(`⚠️ Other setups have risk or technical conditions that are not satisfied.`, `🔴 Weak market breadth is the biggest concern.`, ``, `📌 Wait for market confirmation before entering. Buy only above the trigger and avoid chasing gap-ups.`); }
  else { viewLines.push(`🟢 Market breadth is supportive, but entries still need trigger confirmation.`, ``, `📌 Buy only above the trigger. Avoid chasing gap-ups and keep risk small.`); }
  viewLines.push(``, `💡 Remember: No trade is better than a bad trade.`);

  const footer = [`🔗 <b>Telegram:</b> ${TELEGRAM_CHANNEL}`, `🌐 <b>Website:</b> ${WEBSITE}`, ``, `⚠️ <i>Technical research for educational purposes only. Levels are indicative, not buy/sell recommendations. Always verify live prices and maintain proper risk management.</i>`].join("\n");
  return [header, "", summary, "", RULE, "", picksBlock, "", RULE, "", `🧭 <b>TODAY’S TRADERS ADDA VIEW</b>`, "", ...viewLines, "", footer].join("\n");
}

export type PickStatus = "buy" | "watch" | "weak";
export interface AlertTableRow { n: number; source: string; symbol: string; name: string; close: number; changePercent: number | null; status: PickStatus; statusLabel: string; note: string; entry: number; buyZoneHigh: number; stop: number; riskPercent: number; target1: number; target2: number; rs: number | null; pa: PaBrief | null; score: number | null; confluence?: RowConfluence | null; signalClose?: number; entryState?: EntryState; }
export interface RowConfluence { bull: number; of: number; conflict: boolean; }
export interface AlertTable { brand: string; day: string; scanned: number; breadth: number | null; healthy: boolean; summary: string; rows: AlertTableRow[]; watch?: AlertTableRow[]; bullConfluence?: ConfluenceIdea[]; bottomedOut?: BottomedOutPick[]; sectorHeat?: SectorHeatLine[]; priceSource?: PriceSource; empty: string[]; footer: string[]; }
export interface AlertTableOptions { recommendationsOnly?: boolean; }

/** Table rows for the email and the image. Unchanged behavior. */
export function buildAlertTable(payload: ScannerPayload, backtest: BacktestLine | null, options: AlertTableOptions = {}): AlertTable {
  const breadth = payload.breadth.percent;
  const healthy = breadth != null && breadth >= HEALTHY_BREADTH_PERCENT;
  const shown = new Set<string>();
  const rows: AlertTableRow[] = [];
  const empty: string[] = [];
  const planFields = (p: ScannerPlan) => ({ entry: p.entry, buyZoneHigh: p.buyZoneHigh, stop: p.stop, riskPercent: p.riskPercent, target1: p.target1, target2: p.target2 });
  const today = todaysPicks(payload);
  const watch: AlertTableRow[] = [];
  if (options.recommendationsOnly) {
    for (const pick of today.watch) watch.push({ n: watch.length + 1, source: pick.sources.join(" + "), symbol: pick.symbol, name: shortName(pick.name), close: pick.close, changePercent: pick.changePercent, status: "watch", statusLabel: pick.statusLabel, note: [pick.sector, healthy ? "A risk flag is open; wait for it to clear" : null].filter(Boolean).join(" · ") || "Waiting for the market", ...planFields(pick.plan), rs: pick.rs, pa: pick.pa, score: pick.score });
    for (const pick of today.picks) rows.push({ n: rows.length + 1, source: pick.sources.join(" + "), symbol: pick.symbol, name: shortName(pick.name), close: pick.close, changePercent: pick.changePercent, status: "buy", statusLabel: pick.statusLabel, note: pick.note ?? "All checks pass", ...planFields(pick.plan), rs: pick.rs, pa: pick.pa, score: pick.score });
    empty.push(...today.quiet);
  } else {
    for (const key of ALERT_SCANNER_KEYS) {
      const pick = topScannerPick(payload.results[key], shown);
      if (!pick) { empty.push(SCANNERS[key].menuLabel); continue; }
      shown.add(pick.symbol);
      const r = pick.readiness; const status = scannerBuyingStatus(r); const failed = r.checks.filter((c) => !c.pass && c.key !== "breadth").map((c) => CHECK_SHORT[c.key]);
      rows.push({ n: rows.length + 1, source: SCANNERS[key].menuLabel, symbol: pick.symbol, name: shortName(pick.name), close: pick.close, changePercent: pick.changePercent, status: pickStatus(status.key), statusLabel: shortStatusLabel(status.key), note: failed.length ? `Fails: ${failed.join(", ")}` : r.buyReady ? "All checks pass" : "Passes all but market breadth", ...planFields(r.plan!), rs: pick.rs, pa: paBrief(pick.paRating), score: pick.score });
    }
    for (const { key, label: title } of EXTRA_SOURCES) {
      const section = payload.extras?.[key]; const pick = extraPick(section, shown); if (!pick) { empty.push(title); continue; }
      shown.add(pick.symbol); const failed = extraFailures(pick); const status2 = extraPickStatus(pick, healthy);
      rows.push({ n: rows.length + 1, source: title, symbol: pick.symbol, name: shortName(pick.name), close: pick.close, changePercent: pick.changePercent, status: pickStatus(status2), statusLabel: shortStatusLabel(status2), note: failed.length ? `Fails: ${failed.join(", ")} · ${pick.note}` : pick.note, ...planFields(pick.plan), rs: pick.rs, pa: pick.pa ?? null, score: pick.score });
    }
  }
  const footer: string[] = [];
  if (backtest) footer.push(backtestSentence(backtest));
  footer.push(HORIZON_RESEARCH_NOTE, "Buy only above the trigger; skip if it opens above the limit. Book half at T1, trail SL to cost. SL marked ⚠ is wider than 6%: size down.", "No sure shots. Risk no more than 1% of capital per trade.", "Automated, rule-based research output — not investment advice. Markets carry risk; please do your own diligence.");
  return { brand: ALERT_BRAND, day: payload.candleTimestamp ? dateLabel(payload.candleTimestamp) : payload.sessionDateKey, scanned: payload.scanned, breadth, healthy, summary: healthy ? `Buy ready: ${today.buyReadyTotal} stock${today.buyReadyTotal === 1 ? "" : "s"} across the email sources${today.buyReadyTotal > today.picks.length ? `; top ${today.picks.length} by RS shown` : ""}.` : `No new buys: market breadth is below ${HEALTHY_BREADTH_PERCENT}%. ${today.watchTotal} strong stock${today.watchTotal === 1 ? "" : "s"} waiting for the market.`, rows, ...(options.recommendationsOnly ? { watch } : {}), empty, footer };
}

function extraFailures(pick: ExtraPick): string[] { return pick.failed ? pick.failed.map((k) => CHECK_SHORT[k]) : ["checks unavailable"]; }
function extraPick(section: ExtraSection | undefined, shown: ReadonlySet<string>): ExtraPick | null { const list = section?.top ?? []; const gated = list.filter((p) => !extraFailures(p).length); const pool = [...gated, ...list.filter((p) => extraFailures(p).length)]; return pool.find((p) => !shown.has(p.symbol)) ?? pool[0] ?? null; }
