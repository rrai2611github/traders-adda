import type { ScreenScan } from "../../hooks/useScreenScan.ts";
import { formatPercent, formatPrice } from "../format.ts";
import { movingAverageBreadth } from "../screen/breadth.ts";
import { HORIZON_HOLDING, HORIZON_RESEARCH_NOTE, targetOddsLines } from "../screen/horizonSignal.ts";
import { horizonTargetOdds } from "../screen/horizonOdds.ts";
import { computePositionSize, DEFAULT_RISK_PERCENT } from "../screen/positionSize.ts";
import { canonicalBuyStatus, HEADLINE_HORIZON } from "../screen/stockStatus.ts";
import { entryNoteText, entryState } from "./entryState.ts";
import { escapeHtml } from "./telegram.ts";

const ILLUSTRATIVE_CAPITAL = 100_000;
const rupee = (value: number) => `₹${formatPrice(value)}`;
const pct = (value: number | null | undefined) => value == null ? "—" : formatPercent(value);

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
  const updatedAt = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(scan.updatedAt);
  const pa = row.paRating ? `${row.paRating.score} ${escapeHtml(row.paRating.grade ?? "—")}` : "—";
  const osc = row.oscillatorScore ? `${row.oscillatorScore.score}/15` : "—";
  const rvol = row.rvol?.ratio != null
    ? `${row.rvol.ratio.toFixed(1)}×${row.rvol.projected ? " (projected)" : ""}`
    : "—";

  const sections = [
    `📊 <b>${escapeHtml(row.name)} (${escapeHtml(symbol)}) · Stock research</b>`,
    `🗓 ${escapeHtml(scan.sessionDateKey)} · ${escapeHtml(signal.dataAsOf)} · ${escapeHtml(scan.source.label)} · Scan updated ${escapeHtml(updatedAt)} IST`,
    `🌡 Market breadth: ${breadth == null ? "unavailable" : `${breadth}%`} · Status: <b>${escapeHtml(signal.displayLabel)}</b> (${signal.passed}/${signal.total} checks pass)`,
    `💰 Last ${rupee(row.price)} (${formatPercent(row.changePercent)})${row.sector ? ` · Sector: ${escapeHtml(row.sector)}` : ""}`,
    `📝 ${escapeHtml(signal.status.detail)}`,
  ];

  if (signal.failed.length) {
    sections.push(`❌ Failed checks: ${signal.failed.map(escapeHtml).join(", ")}`);
  }

  sections.push(
    `🔎 Strength: RS ${row.rs ?? "—"} · PA ${pa} · Osc ${osc} · vs 50D ${pct(row.vs50)} · vs 200D ${pct(row.vs200)} · Ext ${pct(row.ext)}`,
    `🧱 Setup: ${escapeHtml(row.stage ?? "none")} · Base ${row.baseWk ?? "—"} wk · depth ${row.baseDepth == null ? "—" : `${row.baseDepth}%`} · pivot ${row.pivotPrice != null ? rupee(row.pivotPrice) : "—"} · RVOL ${rvol} · turnover ${row.turnoverCr != null ? `₹${formatPrice(row.turnoverCr)} Cr` : "—"}`,
  );

  const riskFlags = (row.riskFlags ?? []).slice(0, 4);
  if (riskFlags.length) {
    sections.push(`<b>Risk flags</b>\n${riskFlags.map((flag) => `• ${escapeHtml(flag.label)}: ${escapeHtml(flag.detail)}`).join("\n")}`);
  }

  if (plan) {
    const state = entryState(row.price, plan.entry, plan.buyZoneHigh);
    const toTarget = (target: number) => pct(((target - plan.entry) / plan.entry) * 100);
    const size = computePositionSize({ accountSize: ILLUSTRATIVE_CAPITAL, entry: plan.entry, stop: plan.stop, riskPercent: DEFAULT_RISK_PERCENT });
    const odds = horizonTargetOdds(horizon);
    const lines = [
      `<b>${horizon === "short" ? "Short-term" : horizon === "mid" ? "Mid-term" : "Long-term"} reference levels (not a recommendation)</b>`,
      `▶️ Trigger ${rupee(plan.entry)} · ${escapeHtml(entryNoteText(state))} · skip above ${rupee(plan.buyZoneHigh)}`,
      `🛑 SL ${rupee(plan.stop)} (−${plan.riskPercent.toFixed(1)}%)${plan.stopBasis ? ` · ${escapeHtml(plan.stopBasis)}` : ""}`,
      `🎯 T1 ${rupee(plan.target1)} (${toTarget(plan.target1)}, ${plan.rewardRisk1}R) · T2 ${rupee(plan.target2)} (${toTarget(plan.target2)}, ${plan.rewardRisk2}R)${plan.targetBasis ? `\n   ${escapeHtml(plan.targetBasis)}` : ""}`,
      `📏 Reference size: ${size.quantity} shares for ₹1,00,000 at ${DEFAULT_RISK_PERCENT}% risk (${rupee(size.capitalRequired)} capital) · illustrative only`,
      `🧭 Exits: book half at T1, trail SL to cost; exit at SL or ${HORIZON_HOLDING[horizon]}. Do not chase above ${rupee(plan.buyZoneHigh)}.`,
    ];
    if (odds) {
      const o = targetOddsLines(odds);
      lines.push(
        `📈 Past odds for these rules (${escapeHtml(o.sample)}): ${escapeHtml(o.t1)} · ${escapeHtml(o.t2)} · ${escapeHtml(o.stop)} · avg ${odds.avgR > 0 ? "+" : "−"}${Math.abs(odds.avgR).toFixed(2)}R.`,
      );
    }
    sections.push(lines.join("\n"));
  } else {
    const reason = signal.noTrade
      ? `${signal.noTrade.reason}. ${signal.noTrade.detail}`
      : `No valid ${horizon}-term reference levels are available from the current scan.`;
    sections.push(`<b>No ${horizon}-term reference plan</b> · ${escapeHtml(reason)}`);
  }

  sections.push(
    escapeHtml(HORIZON_RESEARCH_NOTE),
    "<i>Technical research only, not investment advice. Verify current prices and do your own diligence.</i>",
  );
  return sections.join("\n\n");
}
