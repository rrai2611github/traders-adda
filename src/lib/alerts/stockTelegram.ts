import type { ScanRow, ScreenScan } from "../../hooks/useScreenScan.ts";
import { formatPercent, formatPrice } from "../format.ts";
import { movingAverageBreadth } from "../screen/breadth.ts";
import { targetOddsLines } from "../screen/horizonSignal.ts";
import { horizonTargetOdds } from "../screen/horizonOdds.ts";
import { computePositionSize, DEFAULT_RISK_PERCENT } from "../screen/positionSize.ts";
import { canonicalBuyStatus, HEADLINE_HORIZON, type ResolvedBuyStatus } from "../screen/stockStatus.ts";
import { escapeHtml } from "./telegram.ts";

const ILLUSTRATIVE_CAPITAL = 100_000;
const TELEGRAM_CHANNEL = "https://t.me/TradersAddaByRR";
const WEBSITE = "https://traderspro.trade/";

const rupee = (value: number) => `₹${formatPrice(value)}`;
const signedPct = (value: number | null | undefined) => value == null ? "N/A" : formatPercent(value);
const plainPct = (value: number) => `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;

function statusMeta(key: ResolvedBuyStatus["key"]): { emoji: string; label: string; view: string } {
  if (key === "buy-ready") return { emoji: "🟢", label: "BUY READY", view: "BUY READY" };
  if (key === "extended") return { emoji: "🟠", label: "EXTENDED", view: "WAIT FOR PULLBACK" };
  if (key === "avoid") return { emoji: "🔴", label: "AVOID", view: "AVOID / NO TRADE" };
  return { emoji: "🟡", label: "WATCH", view: "WAIT & WATCH" };
}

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

function viewLines(signal: ResolvedBuyStatus, row: ScanRow, breadth: number | null): string[] {
  const failed = signal.failed;
  const breadthText = breadth == null ? "unavailable" : `${breadth}%`;
  if (signal.dataIssue) {
    return [
      `${escapeHtml(row.name)} has a research setup on record, but the latest data is not fresh (${escapeHtml(signal.dataIssue)}).`,
      "",
      "Strategy: Do not act on stale or incomplete data. Verify live prices and wait for a fresh scan.",
    ];
  }
  if (signal.key === "buy-ready") {
    return [
      `${escapeHtml(row.name)} passes the current technical checks${breadth == null ? "" : ` with market breadth at ${breadthText}`}.`,
      "",
      `☑️ ${signal.passed} out of ${signal.total} technical conditions are satisfied.`,
      "",
      `Strategy: Only consider the trigger if live price/data is fresh. Do not chase above ${signal.plan ? rupee(signal.plan.buyZoneHigh) : "the planned buy zone"}.`,
    ];
  }
  if (signal.key === "extended") {
    return [
      `${escapeHtml(row.name)} shows technical strength, but price has moved beyond the planned buy zone.`,
      "",
      `☑️ ${signal.passed} out of ${signal.total} technical conditions are satisfied.`,
      failed.length ? `❌ Failed check: ${escapeHtml(failed.join(", "))}.` : "",
      "",
      `Strategy: Wait for a pullback toward the trigger area. Avoid chasing above ${signal.plan ? rupee(signal.plan.buyZoneHigh) : "the buy zone"}.`,
    ].filter(Boolean);
  }
  if (signal.key === "avoid") {
    return [
      `${escapeHtml(row.name)} does not currently meet the full trade checklist.`,
      "",
      `☑️ ${signal.passed} out of ${signal.total} technical conditions are satisfied.`,
      failed.length ? `❌ Failed check: ${escapeHtml(failed.join(", "))}.` : "",
      "",
      "Strategy: Avoid fresh entry until the failed checks improve.",
    ].filter(Boolean);
  }
  const breadthWeak = failed.some((f) => f.toLowerCase().includes("breadth"));
  return [
    breadthWeak
      ? `${escapeHtml(row.name)} shows encouraging individual technical strength, but overall market breadth remains weak at just ${breadthText}.`
      : `${escapeHtml(row.name)} is close, but the setup is not fully confirmed yet.`,
    "",
    `☑️ ${signal.passed} out of ${signal.total} technical conditions are satisfied.`,
    failed.length ? `❌ ${failed.length === 1 ? "Failed check" : "Failed checks"}: ${escapeHtml(failed.join(", "))}.` : "",
    "",
    breadthWeak
      ? `Strategy: Wait for market breadth to improve before considering an entry. Avoid chasing the stock above ${signal.plan ? rupee(signal.plan.buyZoneHigh) : "the planned buy zone"}.`
      : `Strategy: Wait for the remaining checks to pass. Avoid chasing above ${signal.plan ? rupee(signal.plan.buyZoneHigh) : "the planned buy zone"}.`,
  ].filter(Boolean);
}

/**
 * Decision-ready, research-only stock brief. All status, checks and levels come
 * from the canonical resolver so the message cannot disagree with the website,
 * the emails or the saved call history for the same stock/session/horizon.
 */
export function buildStockAnalysisTelegramMessage(scan: ScreenScan, requestedSymbol: string): string {
  const symbol = requestedSymbol.trim().toUpperCase();
  const row = scan.rows.find((item) => item.symbol === symbol);
  if (!row || row.liquid === false) {
    throw new Error(`No current liquid scan analysis is available for ${symbol}.`);
  }

  const breadthRows = scan.marketRows?.length ? scan.marketRows : scan.rows;
  const breadth = movingAverageBreadth(breadthRows, "vs50").percent;
  const horizon = HEADLINE_HORIZON;
  const signal = canonicalBuyStatus({ row, breadthPercent: breadth, horizon, updatedAt: scan.updatedAt });
  const plan = signal.plan;
  const meta = statusMeta(signal.key);
  const asOf = row.quoteTimestamp ?? scan.updatedAt;
  const dateLine = formatIstDate(asOf);
  const timeLine = formatIstTime(asOf);
  const pa = row.paRating ? `${row.paRating.score} (${escapeHtml(row.paRating.grade ?? "N/A")})` : "N/A";
  const osc = row.oscillatorScore ? `${row.oscillatorScore.score}/15` : "N/A";
  const rvol = row.rvol?.ratio != null ? `${row.rvol.ratio.toFixed(1)}x` : "N/A";
  const turnover = row.turnoverCr != null ? `₹${formatPrice(row.turnoverCr)} Cr` : "N/A";
  const baseWeeks = row.baseWk != null ? `${row.baseWk} weeks` : "N/A";
  const baseDepth = row.baseDepth == null ? "N/A" : `${row.baseDepth}%`;
  const pivot = row.pivotPrice != null ? rupee(row.pivotPrice) : "N/A";
  const feed = feedLabel(scan);

  const sections: string[] = [];

  sections.push(
    `📊 <b>${escapeHtml(symbol)} – STOCK ANALYSIS</b>\n` +
    `🏭 ${escapeHtml(row.name)} | NSE: ${escapeHtml(symbol)}`,
  );

  sections.push(
    `📅 ${escapeHtml(dateLine)}\n` +
    `💰 CMP: ${rupee(row.price)} (${formatPercent(row.changePercent)})\n` +
    `⏱️ Price as of ${escapeHtml(timeLine)} IST (${escapeHtml(feed)})`,
  );

  sections.push(
    `🌡 <b>MARKET STATUS: ${meta.emoji} ${meta.label}</b>\n` +
    `• Market Breadth: ${breadth == null ? "unavailable" : `${breadth}%`}\n` +
    `• Technical Checks: ${signal.passed}/${signal.total} Passed\n` +
    `• ${signal.failed.length ? `Failed Check: ${escapeHtml(signal.failed.join(", "))}` : "Failed Check: None"}`,
  );

  sections.push(
    `🔎 <b>TECHNICAL STRENGTH</b>\n` +
    `• Relative Strength: ${row.rs ?? "N/A"}\n` +
    `• Price Action: ${pa}\n` +
    `• Oscillator: ${osc}\n` +
    `• Above 50-DMA: ${signedPct(row.vs50)}\n` +
    `• Above 200-DMA: ${signedPct(row.vs200)}`,
  );

  sections.push(
    `🧱 <b>CHART SETUP</b>\n` +
    `• Structure: ${escapeHtml(structureLabel(row.stage))}\n` +
    `• Base Formation: ${escapeHtml(baseWeeks)}\n` +
    `• Base Depth: ${escapeHtml(baseDepth)}\n` +
    `• Pivot: ${pivot}\n` +
    `• Relative Volume: ${rvol}\n` +
    `• Turnover: ${turnover}`,
  );

  if (plan) {
    const toTarget = (target: number) => plainPct(((target - plan.entry) / plan.entry) * 100);
    sections.push(
      `🎯 <b>IMPORTANT PRICE LEVELS</b>\n` +
      `🟢 Entry Trigger: ${rupee(plan.entry)}\n` +
      `🛑 Stop Loss: ${rupee(plan.stop)} (-${plan.riskPercent.toFixed(2)}%)\n` +
      `🎯 Target 1: ${rupee(plan.target1)} (${toTarget(plan.target1)})\n` +
      `🎯 Target 2: ${rupee(plan.target2)} (${toTarget(plan.target2)})\n` +
      `⚠️ Avoid Chasing Above: ${rupee(plan.buyZoneHigh)}`,
    );

    const size = computePositionSize({ accountSize: ILLUSTRATIVE_CAPITAL, entry: plan.entry, stop: plan.stop, riskPercent: DEFAULT_RISK_PERCENT });
    sections.push(
      `📏 <b>POSITION SIZING</b>\n` +
      `For a ₹1 lakh portfolio with ${DEFAULT_RISK_PERCENT}% risk:\n` +
      `• Reference Quantity: ${size.quantity} shares\n` +
      `• Capital Required: Approx. ${rupee(size.capitalRequired)}\n` +
      `• Maximum Planned Risk: ${rupee(size.riskBudget)}`,
    );
  } else {
    const reason = signal.noTrade
      ? `${signal.noTrade.reason}. ${signal.noTrade.detail}`
      : signal.dataIssue
        ? `Data not fresh: ${signal.dataIssue}`
        : "No valid reference levels are available from the current scan.";
    sections.push(
      `🎯 <b>IMPORTANT PRICE LEVELS</b>\n` +
      `No reference plan available.\n` +
      `• ${escapeHtml(reason)}`,
    );
  }

  const odds = horizonTargetOdds(horizon);
  if (odds) {
    const o = targetOddsLines(odds);
    const yearRange = o.sample.match(/(\d{4})–(\d{4})/)?.[0] ?? "backtest";
    sections.push(
      `📈 <b>HISTORICAL BACKTEST (${escapeHtml(yearRange)})</b>\n` +
      `Based on ${odds.trades} historical trades:\n` +
      `• T1 Hit: ${Math.round(odds.t1HitPercent)}%\n` +
      `• T2 Hit: ${Math.round(odds.t2HitPercent)}%\n` +
      `• Stop Loss Hit First: ${Math.round(odds.stopFirstPercent)}%\n` +
      `• Average Outcome: ${odds.avgR > 0 ? "+" : ""}${odds.avgR.toFixed(2)}R\n` +
      `• Median Time to T1: ${odds.t1MedianDays == null ? "N/A" : `${odds.t1MedianDays} sessions`}\n` +
      `• Median Time to T2: ${odds.t2MedianDays == null ? "N/A" : `${odds.t2MedianDays} sessions`}`,
    );
  }

  sections.push(
    `🧭 <b>TRADERS ADDA VIEW: ${meta.view}</b>\n\n` +
    viewLines(signal, row, breadth).join("\n"),
  );

  sections.push(
    `🔗 <b>Telegram:</b> ${TELEGRAM_CHANNEL}\n` +
    `🌐 <b>Website:</b> ${WEBSITE}`,
  );

  sections.push(
    `⚠️ <i>Disclaimer: Technical research for educational purposes only. These are reference levels, not buy/sell recommendations. The historical backtest has not demonstrated a consistent trading edge. Verify live prices and manage your risk.</i>`,
  );

  return sections.join("\n\n");
}
