import type { ScanRow, ScreenScan } from "../../hooks/useScreenScan.ts";
import { formatPercent, formatPrice } from "../format.ts";
import { movingAverageBreadth } from "../screen/breadth.ts";
import { canonicalBuyStatus, HEADLINE_HORIZON, type ResolvedBuyStatus } from "../screen/stockStatus.ts";
import { horizonSummaries, horizonSummaryLine } from "../screen/horizonSummary.ts";
import type { BuyHorizon } from "../screen/horizonSignal.ts";
import { TRADE_STATUS } from "../screen/tradeStatus.ts";
import { escapeHtml } from "./telegram.ts";

const TELEGRAM_CHANNEL = "https://t.me/TradersAddaByRR";
const WEBSITE = "https://traderspro.trade/";

const rupee = (value: number) => `₹${formatPrice(value)}`;
const signedPct = (value: number | null | undefined) => value == null ? "N/A" : formatPercent(value);
const plainPct = (value: number) => `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
const cleanSentence = (text: string) => text.trim().replace(/[.]+$/, "");

/** One plain sentence under the single canonical status, matching the Guide and the app. */
const STATUS_SUMMARY: Record<ResolvedBuyStatus["key"], string> = {
  "buy-ready": "All checks pass.",
  watch: "Stock passes; waiting on market breadth or a risk warning to clear.",
  extended: "Price has run past the buy zone; wait for a pullback.",
  avoid: "Does not meet the full checklist; no fresh trade today.",
};

function structureLabel(stage: ScanRow["stage"]): string {
  if (stage === "climbing") return "Climbing";
  if (stage === "breakout") return "Breakout";
  if (stage === "forming") return "Forming base";
  if (stage === "played-out") return "Played out";
  return "N/A";
}

function feedLabel(scan: ScreenScan): string {
  if (scan.source?.id === "mock") return "Simulated Feed";
  if (scan.source?.isRealtime) return "Live Feed";
  return "Delayed Feed";
}

function formatIstDate(timestamp: number): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric" }).format(timestamp);
}

function formatIstTime(timestamp: number): string {
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true })
    .format(timestamp).toUpperCase().replace(/\s/g, " ").trim();
}

const BREADTH_MIN: Record<BuyHorizon, number> = { short: 50, mid: 45, long: 40 };

function statusLines(signal: ResolvedBuyStatus, breadth: number | null): string[] {
  const meta = TRADE_STATUS[signal.key];
  const breadthText = breadth == null ? "unavailable" : `${breadth}%`;
  const breadthMin = BREADTH_MIN[signal.horizon];
  if (signal.dataIssue) {
    return [
      `${meta.emoji} <b>Status: ${meta.label}</b> — Data not fresh: ${escapeHtml(cleanSentence(signal.dataIssue))}.`,
      `🌡 Reference levels are paused until a fresh scan.`,
    ];
  }
  const lines = [
    `${meta.emoji} <b>Status: ${meta.label}</b> — ${STATUS_SUMMARY[signal.key]}`,
    `🌡 Market breadth: ${breadthText}${breadth == null ? "" : breadth >= breadthMin ? " (supports new setups)" : ` (needs ${breadthMin}%+ for this horizon)`}`,
  ];
  lines.push(signal.failed.length
    ? `❌ Failed: ${escapeHtml(signal.failed.join(", "))}.`
    : `☑️ ${signal.passed} of ${signal.total} checks pass.`);
  return lines;
}

/**
 * Short, research-only stock brief for Telegram. One status, three supporting
 * answers (where in the move / chart strength / reference levels), no historical
 * backtest or position sizing. Status, checks and levels come from the canonical
 * resolver so the message cannot disagree with the website, emails or calls.
 */
export function buildStockAnalysisTelegramMessage(scan: ScreenScan, requestedSymbol: string): string {
  const symbol = requestedSymbol.trim().toUpperCase();
  const row = scan.rows.find((item) => item.symbol === symbol);
  if (!row || row.liquid === false) {
    throw new Error(`No current liquid scan analysis is available for ${symbol}.`);
  }

  const breadthRows = scan.marketRows?.length ? scan.marketRows : scan.rows;
  const breadth = movingAverageBreadth(breadthRows, "vs50").percent;
  const signal = canonicalBuyStatus({ row, breadthPercent: breadth, horizon: HEADLINE_HORIZON, updatedAt: scan.updatedAt });
  const plan = signal.plan;
  const asOf = row.quoteTimestamp ?? scan.updatedAt;
  const dateLine = formatIstDate(asOf);
  const timeLine = formatIstTime(asOf);
  const feed = feedLabel(scan);

  const sections: string[] = [];

  sections.push(
    `📊 <b>${escapeHtml(symbol)} – STOCK ANALYSIS</b>\n` +
    `🏭 ${escapeHtml(row.name)} | NSE: ${escapeHtml(symbol)}\n` +
    `📅 ${escapeHtml(dateLine)} · Price ${rupee(row.price)} (${formatPercent(row.changePercent)}) as of ${escapeHtml(timeLine)} IST (${escapeHtml(feed)})`,
  );

  sections.push(statusLines(signal, breadth).join("\n"));

  if (!signal.dataIssue) {
    sections.push(`⏳ <b>Horizon status</b>\n${escapeHtml(horizonSummaryLine(horizonSummaries(row, breadth)))}`);
  }

  const move = [
    structureLabel(row.stage),
    row.baseWk != null ? `Base ${row.baseWk.toFixed(1)} weeks` : "",
    row.baseDepth != null ? `Depth ${row.baseDepth.toFixed(1)}%` : "",
    row.pivotPrice != null ? `Pivot ${rupee(row.pivotPrice)}` : "",
    row.rvol?.ratio != null ? `Volume ${row.rvol.ratio.toFixed(1)}x` : "",
  ].filter((part) => part && part !== "N/A");

  const strength = [
    row.rs != null ? `RS ${row.rs}` : "",
    row.paRating ? `PA ${escapeHtml(row.paRating.score != null ? String(row.paRating.score) : "N/A")}${row.paRating.grade ? ` (${escapeHtml(row.paRating.grade)})` : ""}` : "",
    row.oscillatorScore ? `Momentum ${row.oscillatorScore.score}/15` : "",
    row.vs50 != null ? `${signedPct(row.vs50)} vs 50 DMA` : "",
    row.vs200 != null ? `${signedPct(row.vs200)} vs 200 DMA` : "",
    row.turnoverCr != null ? `Turnover ${rupee(row.turnoverCr)} Cr` : "",
  ].filter((part) => part && !part.startsWith("N/A"));

  const evidence = [
    move.length ? `📍 <b>Where in the move</b>\n${escapeHtml(move.join(" · "))}` : "",
    strength.length ? `📈 <b>Chart strength</b>\n${strength.join(" · ")}` : "",
  ].filter(Boolean);
  if (evidence.length) sections.push(evidence.join("\n"));

  if (plan) {
    const toTarget = (target: number) => plainPct(((target - plan.entry) / plan.entry) * 100);
    sections.push(
      `🎯 <b>Reference levels</b>\n` +
      `Entry ${rupee(plan.entry)} · Stop ${rupee(plan.stop)} (−${plan.riskPercent.toFixed(2)}%) · ` +
      `T1 ${rupee(plan.target1)} (${toTarget(plan.target1)}) · T2 ${rupee(plan.target2)} (${toTarget(plan.target2)}) · ` +
      `Don't chase above ${rupee(plan.buyZoneHigh)}`,
    );
  } else {
    const reason = signal.dataIssue
      ? `Data not fresh: ${cleanSentence(signal.dataIssue)}.`
      : signal.noTrade
        ? `${signal.noTrade.reason}. ${signal.noTrade.detail}`
        : "No valid reference levels are available from the current scan.";
    sections.push(`🎯 <b>Reference levels</b>\nNo reference plan available. ${escapeHtml(reason)}`);
  }

  sections.push(
    `🔗 <b>Telegram:</b> ${TELEGRAM_CHANNEL}\n` +
    `🌐 <b>Website:</b> ${WEBSITE}\n` +
    `⚠️ <i>Technical research for educational purposes only. Levels are indicative, not buy/sell recommendations. Verify live prices and manage your risk.</i>`,
  );

  return sections.join("\n\n");
}
