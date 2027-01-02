import { formatPercent, formatPrice } from "../format.ts";
import { AUTO_LEVEL_RULES, autoLevels } from "../chart/autoLevels.ts";
import { SETUP_BREADTH_MIN, setupStatus } from "../screen/setupGate.ts";
import type { TopPicksPayload } from "../screen/topPicksResults.ts";
import type { Candle } from "../market/types.ts";
import { escapeHtml } from "./telegram.ts";
import { tgFooter } from "./telegramFormat.ts";

export interface StockAlertDailyHistory {
  candles: ReadonlyArray<Candle>;
  source: string;
}

const rupee = (value: number) => `₹${formatPrice(value)}`;
const signedPct = (value: number | null | undefined) => value == null ? "N/A" : formatPercent(value);

function structureLabel(stage: import("../../hooks/useScreenScan.ts").ScanRow["stage"]): string {
  if (stage === "climbing") return "Climbing (active breakout 5+ sessions)";
  if (stage === "breakout") return "Fresh breakout (setup phase)";
  if (stage === "forming") return "Forming base";
  if (stage === "played-out") return "Played out / pullback";
  return "N/A";
}

function feedLabel(scan: { source?: { id?: string; label?: string; isRealtime?: boolean } }): string {
  if (scan.source?.id === "mock") return "Simulated Feed";
  return scan.source?.label?.trim() || (scan.source?.isRealtime ? "Live market feed" : "Delayed market feed");
}

function formatIstDate(timestamp: number): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric" }).format(timestamp);
}

function formatIstTime(timestamp: number): string {
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true })
    .format(timestamp).toUpperCase().replace(/\s/g, " ").trim();
}

function primaryPlanGateLine(breadth: number | null, hasPick: boolean): string {
  if (breadth == null) {
    return "🧭 Broad-market gate: Unavailable.";
  }
  const gate = setupStatus(breadth);
  return `🧭 Broad-market gate: ${gate.allowed ? "PASSED" : "NOT PASSED"} (${breadth}%; requires ${SETUP_BREADTH_MIN}%).` +
    (hasPick ? "" : "\nThis market filter does not make the stock a Pick.");
}

function tradersAddaPickSection(pick: TopPicksPayload["picks"][number] | undefined, rank: number): string {
  if (!pick) {
    return "⭐ <b>Traders Adda Pick</b>\nNot in today's app Picks list; no Pick plan is shown.";
  }

  const lines = [`⭐ <b>Traders Adda Pick #${rank} plan</b>\n${escapeHtml(pick.analysis.headline)}`];
  if (pick.buy != null && pick.stop != null) {
    const stopPercent = pick.analysis.plan?.stopPercent ?? ((pick.buy - pick.stop) / pick.buy) * 100;
    const targets = pick.analysis.plan?.targets;
    lines.push(
      `Pick levels: Buy ${rupee(pick.buy)} · Stop ${rupee(pick.stop)} (−${stopPercent.toFixed(1)}%)` +
      (targets ? ` · T1 ${rupee(targets.t1)} (+${targets.t1Percent}%) · T2 ${rupee(targets.t2)} (+${targets.t2Percent}%)` : "")
    );
  }
  return lines.join("\n");
}

function lifecycleNote(stage: import("../../hooks/useScreenScan.ts").ScanRow["stage"], hasPick: boolean): string {
  if (!hasPick && stage) return "Setup phase is context only; it does not change the no-Pick verdict above.";
  if (stage === "breakout" || stage === "climbing") return "Lifecycle label only; the Traders Adda Pick status is above.";
  return "";
}

function supportResistanceSection(dailyHistory: StockAlertDailyHistory | null): string {
  const candles = dailyHistory?.candles ?? [];
  const latest = candles.at(-1);
  const heading = "📐 <b>Nearby daily support &amp; resistance</b>";
  if (!dailyHistory || !latest || !Number.isFinite(latest.close) || latest.close <= 0) {
    return `${heading}\nDaily history unavailable; levels were not calculated.`;
  }

  const minimumCandles = AUTO_LEVEL_RULES.pivotBars * 2 + AUTO_LEVEL_RULES.atrPeriod + 2;
  if (candles.length < minimumCandles) {
    return `${heading}\nInsufficient daily history; levels were not calculated.`;
  }

  const levels = autoLevels(candles);
  const nearest = (kind: "support" | "resistance") => levels
    .filter((level) => level.kind === kind)
    .sort((a, b) => kind === "support" ? b.price - a.price : a.price - b.price)[0];
  const describe = (kind: "support" | "resistance") => {
    const level = nearest(kind);
    if (!level) return `No confirmed ${kind} zone within ${AUTO_LEVEL_RULES.maxDistancePercent}% of the daily close.`;
    const distance = Math.abs((level.price / latest.close - 1) * 100).toFixed(1);
    const direction = kind === "support" ? "below" : "above";
    return `${kind === "support" ? "Support" : "Resistance"} zone ${rupee(level.zoneLow)}–${rupee(level.zoneHigh)} (${distance}% ${direction} daily close; ${level.touches} swing touches)`;
  };

  return `${heading}\n` +
    `Daily history: ${escapeHtml(dailyHistory.source)} · ${escapeHtml(formatIstDate(latest.t))} candle (may still be forming intraday).\n` +
    `${describe("support")}\n${describe("resistance")}\n` +
    "<i>App daily swing-cluster levels are context only—not entry, stop, or target levels.</i>";
}

/**
 * One app-aligned stock verdict for Telegram. Horizon-based research statuses
 * are intentionally omitted so they cannot conflict with the Pick decision.
 */
export function buildStockAnalysisTelegramMessage(
  scan: import("../../hooks/useScreenScan.ts").ScreenScan,
  requestedSymbol: string,
  topPicks: Pick<TopPicksPayload, "breadth50" | "picks">,
  dailyHistory: StockAlertDailyHistory | null = null,
): string {
  const symbol = requestedSymbol.trim().toUpperCase();
  const row = scan.rows.find((item) => item.symbol === symbol);
  if (!row || row.liquid === false) {
    throw new Error(`No current liquid scan analysis is available for ${symbol}.`);
  }

  const pickIndex = topPicks.picks.findIndex((item) => item.symbol === symbol);
  const pick = pickIndex >= 0 ? topPicks.picks[pickIndex] : undefined;
  const pickRank = pickIndex + 1;
  const asOf = row.quoteTimestamp ?? scan.updatedAt;
  const dateLine = formatIstDate(asOf);
  const timeLine = formatIstTime(asOf);
  const feed = feedLabel(scan);
  const headline = pick
    ? `${symbol} — TRADERS ADDA PICK #${pickRank}`
    : `${symbol} — NO TRADERS ADDA PICK TODAY`;

  const sections: string[] = [];

  sections.push(
    `📊 <b>${escapeHtml(headline)}</b>\n` +
    `🏭 ${escapeHtml(row.name)} | NSE: ${escapeHtml(symbol)}\n` +
    `📅 ${escapeHtml(dateLine)} · Price ${rupee(row.price)} (${formatPercent(row.changePercent)}) as of ${escapeHtml(timeLine)} IST · Quote source: ${escapeHtml(feed)}`
  );

  sections.push(tradersAddaPickSection(pick, pickRank));
  sections.push(primaryPlanGateLine(topPicks.breadth50, Boolean(pick)));

  const pivotVsPrice = row.pivotPrice != null && row.pivotPrice > 0 ? ((row.price - row.pivotPrice) / row.pivotPrice) * 100 : null;
  const move = [
    structureLabel(row.stage),
    row.baseWk != null ? `Base ${row.baseWk.toFixed(1)} weeks` : "",
    row.baseDepth != null ? `Depth ${row.baseDepth.toFixed(1)}%` : "",
    row.pivotPrice != null ? `Pivot ${rupee(row.pivotPrice)}${pivotVsPrice == null ? "" : ` (${pivotVsPrice >= 0 ? "+" : ""}${pivotVsPrice.toFixed(1)}% vs pivot)`}` : "",
    row.rvol?.ratio != null
      ? `${row.rvol.projected ? "Projected RVOL ~" : "RVOL "}${row.rvol.ratio.toFixed(1)}x (context only)`
      : "",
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
    move.length ? `📍 <b>Where in the move</b>\n${escapeHtml(move.join(" · "))}${lifecycleNote(row.stage, Boolean(pick)) ? `\n<i>${escapeHtml(lifecycleNote(row.stage, Boolean(pick)))}</i>` : ""}` : "",
    strength.length ? `📈 <b>Chart strength</b>\n${strength.join(" · ")}` : "",
  ].filter(Boolean);
  if (evidence.length) sections.push(evidence.join("\n\n"));

  sections.push(supportResistanceSection(dailyHistory));
  sections.push(tgFooter());

  return sections.join("\n\n");
}
