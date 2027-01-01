import { formatPercent, formatPrice } from "../format.ts";
import { movingAverageBreadth } from "../screen/breadth.ts";
import { SETUP_BREADTH_MIN, setupStatus } from "../screen/setupGate.ts";
import { canonicalBuyStatus, HEADLINE_HORIZON, type ResolvedBuyStatus } from "../screen/stockStatus.ts";
import { HORIZON_LABELS, horizonSummaries, horizonSummaryLine } from "../screen/horizonSummary.ts";
import { HORIZON_BREADTH_MIN, type BuyHorizon } from "../screen/horizonSignal.ts";
import { TRADE_STATUS } from "../screen/tradeStatus.ts";
import { escapeHtml } from "./telegram.ts";
import { tgFooter } from "./telegramFormat.ts";

const rupee = (value: number) => `₹${formatPrice(value)}`;
const signedPct = (value: number | null | undefined) => value == null ? "N/A" : formatPercent(value);
const plainPct = (value: number) => `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
const cleanSentence = (text: string) => text.trim().replace(/[.]+$/, "");

function structureLabel(stage: import("../../hooks/useScreenScan.ts").ScanRow["stage"]): string {
  if (stage === "climbing") return "Climbing (active breakout 5+ sessions)";
  if (stage === "breakout") return "Breakout (near pivot/buy zone)";
  if (stage === "forming") return "Forming base";
  if (stage === "played-out") return "Played out / pullback";
  return "N/A";
}

function feedLabel(scan: { source?: { id?: string; isRealtime?: boolean } }): string {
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

function statusLines(signal: ResolvedBuyStatus, breadth: number | null): string[] {
  const meta = TRADE_STATUS[signal.key];
  const breadthText = breadth == null ? "unavailable" : `${breadth}%`;
  const breadthMin = HORIZON_BREADTH_MIN[signal.horizon];
  const horizonLabel = HORIZON_LABELS[signal.horizon];
  const breadthNote = breadth == null
    ? ""
    : breadth >= breadthMin
      ? ` (meets the ${horizonLabel.toLowerCase()} threshold of ${breadthMin}%)`
      : ` (below the ${horizonLabel.toLowerCase()} threshold of ${breadthMin}%)`;
  if (signal.dataIssue) {
    return [
      `${meta.emoji} <b>${horizonLabel} checklist: ${meta.label}</b> — Data not fresh: ${escapeHtml(cleanSentence(signal.dataIssue))}.`,
      `⏸ Reference levels are paused until a fresh scan.`,
    ];
  }
  const lines = [
    `${meta.emoji} <b>${horizonLabel} checklist: ${meta.label}</b> — ${escapeHtml(cleanSentence(signal.detail))}.`,
    `🌡 Market breadth: ${breadthText}${breadthNote}`,
  ];
  lines.push(signal.failed.length
    ? `❌ Failed checklist: ${escapeHtml(signal.failed.join(", "))}.`
    : `☑️ ${signal.passed} of ${signal.total} checklist checks pass.`);
  return lines;
}

function primaryPlanGateLine(breadth: number | null, horizon: BuyHorizon): string {
  if (breadth == null) {
    return "🧭 Primary-plan market gate: Unavailable; real-buy eligibility cannot be confirmed.";
  }
  const gate = setupStatus(breadth);
  return `🧭 Primary plan gate: ${gate.allowed ? "OPEN" : "BLOCKED"} (${breadth}%; needs ${SETUP_BREADTH_MIN}%). Separate market filter; it does not override the ${HORIZON_LABELS[horizon].toLowerCase()} checklist or make a stock Buy ready.`;
}

/**
 * Short, research-only stock brief for Telegram. One status, three supporting
 * answers (where in the move / chart strength / reference levels), no historical
 * backtest or position sizing. Horizon checks and levels come from the canonical
 * resolver; the primary-plan market gate is a separate rule.
 */
export function buildStockAnalysisTelegramMessage(scan: import("../../hooks/useScreenScan.ts").ScreenScan, requestedSymbol: string): string {
  const symbol = requestedSymbol.trim().toUpperCase();
  const row = scan.rows.find((item) => item.symbol === symbol);
  if (!row || row.liquid === false) {
    throw new Error(`No current liquid scan analysis is available for ${symbol}.`);
  }

  const breadthRows = (scan.marketRows ?? scan.rows).filter((item) => item.liquid !== false);
  const breadth = movingAverageBreadth(breadthRows, "vs50").percent;
  const signal = canonicalBuyStatus({ row, breadthPercent: breadth, horizon: HEADLINE_HORIZON, updatedAt: scan.updatedAt });
  const plan = signal.plan;
  const asOf = row.quoteTimestamp ?? scan.updatedAt;
  const dateLine = formatIstDate(asOf);
  const timeLine = formatIstTime(asOf);
  const feed = feedLabel(scan);
  const horizonLabel = HORIZON_LABELS[signal.horizon];
  const headlineHorizon = horizonLabel.replace(" ", "-").toUpperCase();
  const notBuyReady = signal.key === "buy-ready" ? "" : " · NOT BUY-READY";

  const sections: string[] = [];

  sections.push(
    `📊 <b>${escapeHtml(symbol)} — ${headlineHorizon} ${escapeHtml(signal.label.toUpperCase())}${notBuyReady}</b>\n` +
    `🏭 ${escapeHtml(row.name)} | NSE: ${escapeHtml(symbol)}\n` +
    `📅 ${escapeHtml(dateLine)} · Price ${rupee(row.price)} (${formatPercent(row.changePercent)}) as of ${escapeHtml(timeLine)} IST (${escapeHtml(feed)})`
  );

  sections.push([...statusLines(signal, breadth), primaryPlanGateLine(breadth, signal.horizon)].join("\n"));

  if (!signal.dataIssue) {
    sections.push(
      `⏳ <b>Status by horizon</b>\n${escapeHtml(horizonSummaryLine(horizonSummaries(row, breadth)))}\n<i>Each horizon has separate checks; these statuses can differ.</i>`
    );
  }

  const pivotVsPrice = row.pivotPrice != null && row.pivotPrice > 0 ? ((row.price - row.pivotPrice) / row.pivotPrice) * 100 : null;
  const move = [
    structureLabel(row.stage),
    row.baseWk != null ? `Base ${row.baseWk.toFixed(1)} weeks` : "",
    row.baseDepth != null ? `Depth ${row.baseDepth.toFixed(1)}%` : "",
    row.pivotPrice != null ? `Pivot ${rupee(row.pivotPrice)}${pivotVsPrice == null ? "" : ` (${pivotVsPrice >= 0 ? "+" : ""}${pivotVsPrice.toFixed(1)}% vs pivot)`}` : "",
    row.rvol?.ratio != null
      ? `${row.rvol.projected ? "Projected RVOL ~" : "RVOL "}${row.rvol.ratio.toFixed(1)}x (context only; not a checklist failure)`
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
    move.length ? `📍 <b>Where in the move</b>\n${escapeHtml(move.join(" · "))}${row.stage === "climbing" ? "\n<i>Active breakout held 5+ sessions without exit; lifecycle label, not a buy signal or buy-zone status.</i>" : ""}` : "",
    strength.length ? `📈 <b>Chart strength</b>\n${strength.join(" · ")}` : "",
  ].filter(Boolean);
  if (evidence.length) sections.push(evidence.join("\n\n"));

  if (plan) {
    const toTarget = (target: number) => plainPct(((target - plan.entry) / plan.entry) * 100);
    sections.push(
      `🎯 <b>Reference levels (${horizonLabel.toLowerCase()})</b>\n` +
      `Entry ${rupee(plan.entry)} · Stop ${rupee(plan.stop)} (−${plan.riskPercent.toFixed(2)}%) · ` +
      `T1 ${rupee(plan.target1)} (${toTarget(plan.target1)}) · T2 ${rupee(plan.target2)} (${toTarget(plan.target2)}) · ` +
      `Don't chase above ${rupee(plan.buyZoneHigh)}\n` +
      `<i>Reference only; separate from the app Trade Plan and not a recommendation.</i>`
    );
  } else {
    const reason = signal.dataIssue
      ? `Data not fresh: ${cleanSentence(signal.dataIssue)}.`
      : signal.noTrade
        ? `${signal.noTrade.reason}. ${signal.noTrade.detail}`
        : "No valid reference levels are available from the current scan.";
    sections.push(`🎯 <b>Reference levels</b>\nNo reference plan available. ${escapeHtml(reason)}`);
  }

  sections.push(tgFooter());

  return sections.join("\n\n");
}
