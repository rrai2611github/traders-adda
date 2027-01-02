import { formatPercent, formatPrice } from "../format.ts";
import { AUTO_LEVEL_RULES, autoLevels } from "../chart/autoLevels.ts";
import { SETUP_BREADTH_MIN, setupStatus } from "../screen/setupGate.ts";
import { displayScreenName } from "../screen/screenDisplayNames.ts";
import type { ScanRow, ScreenScan } from "../../hooks/useScreenScan.ts";
import type { TopPicksPayload } from "../screen/topPicksResults.ts";
import type { Candle } from "../market/types.ts";
import { escapeHtml } from "./telegram.ts";
import { tgFooter, tgHeader, tgMessage, tgSection } from "./telegramFormat.ts";

export interface StockAlertDailyHistory {
  candles: ReadonlyArray<Candle>;
  source: string;
}

const rupee = (value: number) => `₹${formatPrice(value)}`;
const signedPct = (value: number | null | undefined) => value == null ? "N/A" : formatPercent(value);

function structureLabel(stage: ScanRow["stage"]): string {
  if (stage === "climbing") return "Climbing (active breakout 5+ sessions)";
  if (stage === "breakout") return "Fresh breakout (setup phase)";
  if (stage === "forming") return "Forming base";
  if (stage === "played-out") return "Played out / pullback";
  return "N/A";
}

function scannerStageLabel(stage: NonNullable<ScanRow["stage"]>): string {
  if (stage === "climbing") return "Climbing";
  if (stage === "breakout") return "Fresh breakout";
  if (stage === "forming") return "Base forming";
  return "Played out";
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
    return tgSection("🌡", "Market breadth gate", [
      "Unavailable.",
      ...(hasPick ? [] : ["<i>This market filter does not make the stock a Pick.</i>"]),
    ]);
  }
  const gate = setupStatus(breadth);
  return tgSection("🌡", "Market breadth gate", [
    `${gate.allowed ? "PASSED" : "NOT PASSED"} · ${breadth}% (requires ${SETUP_BREADTH_MIN}%).`,
    ...(hasPick ? [] : ["<i>This market filter does not make the stock a Pick.</i>"]),
  ]);
}

function tradersAddaPickSection(pick: TopPicksPayload["picks"][number] | undefined, rank: number): string {
  if (!pick) {
    return tgSection("⭐", "Traders Adda Pick", "Not in today's app Picks list; no Pick plan is shown.");
  }

  const lines = [escapeHtml(pick.analysis.headline)];
  if (pick.buy != null && pick.stop != null) {
    const stopPercent = pick.analysis.plan?.stopPercent ?? ((pick.buy - pick.stop) / pick.buy) * 100;
    const targets = pick.analysis.plan?.targets;
    lines.push(`Buy ${rupee(pick.buy)} · Stop ${rupee(pick.stop)} (−${stopPercent.toFixed(1)}%)`);
    if (targets) lines.push(`T1 ${rupee(targets.t1)} (+${targets.t1Percent}%) · T2 ${rupee(targets.t2)} (+${targets.t2Percent}%)`);
  }
  return tgSection("⭐", `Traders Adda Pick #${rank}`, lines);
}

function lifecycleNote(stage: ScanRow["stage"], hasPick: boolean): string {
  if (!hasPick && stage) return "Setup phase is context only; it does not change the no-Pick verdict above.";
  if (stage === "breakout" || stage === "climbing") return "Lifecycle label only; the Traders Adda Pick status is above.";
  return "";
}

function coreSetupMatchesSection(scan: ScreenScan, row: ScanRow): string {
  const rows = [row, ...(scan.extraRows ?? []).filter((item) => item.symbol === row.symbol)];
  const matches = new Map<string, ScanRow["stage"]>();
  for (const candidate of rows) {
    for (const screen of candidate.screens) {
      if (!matches.has(screen)) matches.set(screen, candidate.stage);
    }
  }

  const lines = matches.size
    ? [...matches].map(([screen, stage]) =>
      `${escapeHtml(displayScreenName(screen))}${stage ? ` — ${escapeHtml(scannerStageLabel(stage))}` : ""}`,
    )
    : ["No core setup screen matched this scan."];
  lines.push("<i>Screen matches are context only, not separate buy signals.</i>");
  return tgSection("🔎", "Core setup matches", lines);
}

function supportResistanceSection(dailyHistory: StockAlertDailyHistory | null): string {
  const candles = dailyHistory?.candles ?? [];
  const latest = candles.at(-1);
  const heading = "Nearby daily support & resistance";
  if (!dailyHistory || !latest || !Number.isFinite(latest.close) || latest.close <= 0) {
    return tgSection("📐", heading, "Daily history unavailable; levels were not calculated.");
  }

  const minimumCandles = AUTO_LEVEL_RULES.pivotBars * 2 + AUTO_LEVEL_RULES.atrPeriod + 2;
  if (candles.length < minimumCandles) {
    return tgSection("📐", heading, "Insufficient daily history; levels were not calculated.");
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

  return tgSection("📐", heading, [
    describe("support"),
    describe("resistance"),
    `Daily history: ${escapeHtml(dailyHistory.source)} · ${escapeHtml(formatIstDate(latest.t))} candle (may still be forming intraday).`,
    "<i>App daily swing-cluster levels are context only—not entry, stop, or target levels.</i>",
  ]);
}

/**
 * One app-aligned stock verdict for Telegram. Horizon-based research statuses
 * are intentionally omitted so they cannot conflict with the Pick decision.
 */
export function buildStockAnalysisTelegramMessage(
  scan: ScreenScan,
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

  sections.push(tgHeader(headline, [
    `🏭 ${escapeHtml(row.name)} · NSE: ${escapeHtml(symbol)}`,
    `📅 ${escapeHtml(dateLine)} · ${escapeHtml(timeLine)} IST`,
    `💰 ${rupee(row.price)} (${formatPercent(row.changePercent)})`,
    `Quote source: ${escapeHtml(feed)}`,
  ]));
  sections.push(tradersAddaPickSection(pick, pickRank));
  sections.push(primaryPlanGateLine(topPicks.breadth50, Boolean(pick)));

  const pivotVsPrice = row.pivotPrice != null && row.pivotPrice > 0 ? ((row.price - row.pivotPrice) / row.pivotPrice) * 100 : null;
  const move = [
    row.stage ? `Stage: ${structureLabel(row.stage)}` : "",
    row.baseWk != null ? `Base length: ${row.baseWk.toFixed(1)} weeks` : "",
    row.baseDepth != null ? `Base depth: ${row.baseDepth.toFixed(1)}%` : "",
    row.pivotPrice != null ? `Pivot: ${rupee(row.pivotPrice)}${pivotVsPrice == null ? "" : ` (${pivotVsPrice >= 0 ? "+" : ""}${pivotVsPrice.toFixed(1)}% vs pivot)`}` : "",
    row.rvol?.ratio != null
      ? `${row.rvol.projected ? "Projected RVOL: ~" : "RVOL: "}${row.rvol.ratio.toFixed(1)}x (context only)`
      : "",
  ].filter((part) => part && !part.includes("N/A"));

  const strength = [
    [
      row.rs != null ? `RS ${row.rs}` : "",
      row.paRating?.score != null ? `PA ${escapeHtml(String(row.paRating.score))}${row.paRating.grade ? ` (${escapeHtml(row.paRating.grade)})` : ""}` : "",
      row.oscillatorScore ? `Momentum ${row.oscillatorScore.score}/15` : "",
    ].filter(Boolean).join(" · "),
    [
      row.vs50 != null ? `${signedPct(row.vs50)} vs 50 DMA` : "",
      row.vs200 != null ? `${signedPct(row.vs200)} vs 200 DMA` : "",
    ].filter(Boolean).join(" · "),
    row.turnoverCr != null ? `Turnover ${rupee(row.turnoverCr)} Cr` : "",
  ].filter(Boolean);

  const evidence = [
    move.length ? tgSection("📍", "Where in the move", [
      ...move.map(escapeHtml),
      ...(lifecycleNote(row.stage, Boolean(pick)) ? [`<i>${escapeHtml(lifecycleNote(row.stage, Boolean(pick)))}</i>`] : []),
    ]) : "",
    strength.length ? tgSection("📈", "Chart strength", strength) : "",
  ].filter(Boolean);
  if (evidence.length) sections.push(evidence.join("\n\n"));

  sections.push(coreSetupMatchesSection(scan, row));
  sections.push(supportResistanceSection(dailyHistory));
  sections.push(tgFooter());

  return tgMessage(sections);
}
