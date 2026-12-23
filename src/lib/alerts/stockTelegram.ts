import type { ScreenScan } from "../../hooks/useScreenScan.ts";
import { formatPercent, formatPrice } from "../format.ts";
import { movingAverageBreadth } from "../screen/breadth.ts";
import { HORIZON_RESEARCH_NOTE } from "../screen/horizonSignal.ts";
import { resolveBuyStatus } from "../screen/stockStatus.ts";
import { escapeHtml } from "./telegram.ts";

export function buildStockAnalysisTelegramMessage(scan: ScreenScan, requestedSymbol: string): string {
  const symbol = requestedSymbol.trim().toUpperCase();
  const row = scan.rows.find((item) => item.symbol === symbol);
  if (!row || row.liquid === false) {
    throw new Error(`No current liquid scan analysis is available for ${symbol}.`);
  }

  const breadth = movingAverageBreadth(scan.rows, "vs50").percent;
  const signal = resolveBuyStatus(row, breadth, "mid", scan.updatedAt);
  const checks = signal.status.checks;
  const passingChecks = checks.filter((check) => check.pass).length;
  const updatedAt = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(scan.updatedAt);
  const line = (value: number | null) => value == null ? "—" : formatPercent(value);
  const sections = [
    `📊 <b>${escapeHtml(row.name)} (${escapeHtml(symbol)}) · Stock research</b>`,
    `🗓 ${escapeHtml(scan.sessionDateKey)} · ${escapeHtml(scan.source.label)} · Scan updated ${escapeHtml(updatedAt)} IST`,
    `Price snapshot: <b>₹${formatPrice(row.price)}</b> (${formatPercent(row.changePercent)})`,
    `Stage: ${escapeHtml(row.stage ?? "none")} · Screens: ${row.screens.length ? row.screens.map(escapeHtml).join(", ") : "none"}`,
    `Trend: vs 50-DMA ${line(row.vs50)} · vs 200-DMA ${line(row.vs200)} · RS ${row.rs ?? "—"} · PA ${row.paRating ? `${row.paRating.score} ${escapeHtml(row.paRating.grade ?? "—")}` : "—"}`,
    `Market breadth: ${breadth == null ? "unavailable" : `${breadth}%`} · Mid-term research checks: ${passingChecks}/${checks.length} pass`,
    `Research status: <b>${escapeHtml(signal.status.label)}</b> · ${escapeHtml(signal.status.detail)}`,
  ];

  if (signal.plan) {
    sections.push(
      `<b>Mid-term reference levels (not a recommendation)</b>`,
      `Entry ₹${formatPrice(signal.plan.entry)} · Stop ₹${formatPrice(signal.plan.stop)} (${signal.plan.riskPercent.toFixed(1)}% risk) · T1 ₹${formatPrice(signal.plan.target1)} · T2 ₹${formatPrice(signal.plan.target2)}`,
    );
  } else {
    const reason = signal.noTrade
      ? `${signal.noTrade.reason}. ${signal.noTrade.detail}`
      : "No valid mid-term reference levels are available from the current scan.";
    sections.push(`<b>No mid-term reference plan</b> · ${escapeHtml(reason)}`);
  }

  const riskFlags = (row.riskFlags ?? []).slice(0, 4);
  if (riskFlags.length) {
    sections.push(`<b>Risk flags</b>\n${riskFlags.map((flag) => `• ${escapeHtml(flag.label)}: ${escapeHtml(flag.detail)}`).join("\n")}`);
  }
  sections.push(
    escapeHtml(HORIZON_RESEARCH_NOTE),
    "<i>Technical research only, not investment advice. Verify current prices and do your own diligence.</i>",
  );
  return sections.join("\n\n");
}
