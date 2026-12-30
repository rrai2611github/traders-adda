import { scannerBuyingStatus } from "../screen/buyingStatus.ts";
import { type ScannerPayload, type ScannerRow } from "../screen/chartinkScans.ts";
import { HORIZON_RESEARCH_NOTE } from "../screen/horizonSignal.ts";
import { shortStatusLabel, TRADE_STATUS, type TradeStatusKey } from "../screen/tradeStatus.ts";
import { ALERT_BRAND } from "./brand.ts";
import { alertPicks, shortName } from "./scannerAlert.ts";
import { entryNoteText, entryState, type EntryKind } from "./entryState.ts";
import { escapeHtml } from "./telegram.ts";

const MAX_EVENTS = 8;
const TELEGRAM_CHANNEL = "https://t.me/TradersAddaByRR";
const WEBSITE = "https://traderspro.trade/";

export interface TrackedState {
  status: string;
  entryKind: EntryKind | null;
  stop: number | null;
  t1Hit?: boolean;
  t2Hit?: boolean;
  price: number;
  sessionDateKey: string;
}

export interface StateChangeEvent {
  symbol: string;
  name: string;
  reason: string;
  status: string;
  price: number;
  changePercent: number;
  rs: number | null;
  row: ScannerRow;
}

const inr = (v: number) => `₹${v.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const pct = (v: number) => `${v > 0 ? "+" : v < 0 ? "-" : ""}${Math.abs(v).toFixed(2)}%`;
const PRIORITY = ["stop", "target", "entry", "status", "removed"] as const;

/**
 * Compares the current scanner universe against the previous checkpoint and
 * returns only meaningful transitions (new buy-ready/status change, trigger/skip
 * zone, stop cross, T1/T2 hit, or removal). An empty checkpoint establishes a
 * silent baseline so a cold start does not fire a burst of alerts.
 */
export function evaluateStateChanges(
  payload: ScannerPayload,
  previous: Record<string, TrackedState>,
  options: { includeBaseline?: boolean } = {},
): { events: StateChangeEvent[]; next: Record<string, TrackedState> } {
  const picks = alertPicks(payload, "setupReady");
  const next: Record<string, TrackedState> = {};
  const candidates: Array<{ event: StateChangeEvent; priority: number }> = [];
  const baseline = Object.keys(previous).length === 0 && !options.includeBaseline;

  for (const pick of picks) {
    const row = pick.row;
    const plan = row.readiness.plan;
    if (!plan) continue;
    const status = scannerBuyingStatus(row.readiness);
    const state = entryState(row.price, plan.entry, plan.buyZoneHigh);
    const t1Hit = row.price >= plan.target1;
    const t2Hit = row.price >= plan.target2;
    const current: TrackedState = {
      status: status.key,
      entryKind: state.kind,
      stop: plan.stop,
      t1Hit,
      t2Hit,
      price: row.price,
      sessionDateKey: payload.sessionDateKey,
    };
    next[row.symbol] = current;
    const prior = previous[row.symbol];
    if (!prior) {
      if (baseline) continue;
      if (status.key !== "buy-ready" && state.kind === "waiting") continue;
      candidates.push({
        priority: PRIORITY.indexOf("status"),
        event: {
          symbol: row.symbol, name: row.name, row,
          reason: status.key === "buy-ready"
            ? `New Buy Ready (all checks pass)`
            : `${shortStatusLabel(status.key)}: ${entryNoteText(state)}`,
          status: shortStatusLabel(status.key), price: row.price, changePercent: row.changePercent, rs: row.rs,
        },
      });
      continue;
    }

    const changes: Array<{ priority: number; reason: string }> = [];
    if (prior.stop != null && row.price <= prior.stop && prior.price > prior.stop) {
      changes.push({ priority: PRIORITY.indexOf("stop"), reason: `Stop-loss hit / invalidated at ${inr(prior.stop)} (price at or below SL) - review, do not average down blindly` });
    }
    if (!prior.t2Hit && t2Hit) {
      changes.push({ priority: PRIORITY.indexOf("target"), reason: `Target 2 hit at ${inr(plan.target2)} - review booking/trailing as per your plan` });
    } else if (!prior.t1Hit && t1Hit) {
      changes.push({ priority: PRIORITY.indexOf("target"), reason: `Target 1 hit at ${inr(plan.target1)} - consider partial booking / trail SL to cost` });
    }
    if (prior.entryKind !== state.kind && state.kind !== "waiting") {
      changes.push({
        priority: PRIORITY.indexOf("entry"),
        reason: state.kind === "triggered"
          ? `Trigger crossed / entry zone reached (${inr(plan.entry)} to ${inr(plan.buyZoneHigh)})`
          : `Past skip level (${inr(plan.buyZoneHigh)}) - do not chase`,
      });
    }
    if (prior.status !== status.key) {
      const failed = status.failed.filter((label) => label !== "Market breadth");
      changes.push({
        priority: PRIORITY.indexOf("status"),
        reason: status.key === "buy-ready"
          ? `Now ${shortStatusLabel(status.key)} (all checks pass)`
          : `Status changed to ${shortStatusLabel(status.key)}${failed.length ? ` (fails ${failed.join(", ").toLowerCase()})` : ""}`,
      });
    }
    if (changes.length) {
      changes.sort((a, b) => a.priority - b.priority);
      candidates.push({
        priority: changes[0].priority,
        event: {
          symbol: row.symbol, name: row.name, row,
          reason: changes.map((c) => c.reason).join(" | "),
          status: shortStatusLabel(status.key), price: row.price, changePercent: row.changePercent, rs: row.rs,
        },
      });
    }
  }

  if (!baseline) {
    for (const [symbol, prior] of Object.entries(previous)) {
      if (next[symbol] || (prior.status !== "buy-ready" && prior.entryKind !== "triggered")) continue;
      const priorRow = picks.find((p) => p.row.symbol === symbol)?.row;
      candidates.push({
        priority: PRIORITY.indexOf("removed"),
        event: {
          symbol,
          name: priorRow?.name ?? symbol,
          row: priorRow ?? ({ symbol, name: symbol, price: prior.price, changePercent: 0, rs: null } as ScannerRow),
          reason: "No longer in the ready/watch list (plan or checks no longer valid)",
          status: "Removed",
          price: prior.price,
          changePercent: 0,
          rs: null,
        },
      });
    }
  }

  const events = candidates
    .sort((a, b) => a.priority - b.priority || (b.event.rs ?? -1) - (a.event.rs ?? -1))
    .slice(0, MAX_EVENTS)
    .map((item) => item.event);
  return { events, next };
}

function statusEmojiFor(status: string): string {
  const match = Object.entries(TRADE_STATUS).find(([key]) => status.startsWith(TRADE_STATUS[key as TradeStatusKey].label));
  return match ? `${match[1]} ` : "";
}

function eventLine(n: number, event: StateChangeEvent): string {
  const plan = event.row.readiness?.plan;
  const state = plan ? entryState(event.price, plan.entry, plan.buyZoneHigh) : null;
  const lines = [
    `<b>${n}. ${escapeHtml(event.symbol)}</b> – ${escapeHtml(shortName(event.name))} · Price ${inr(event.price)} (${pct(event.changePercent)})`,
    `🔔 ${escapeHtml(event.reason)} · ${statusEmojiFor(event.status)}<b>${escapeHtml(event.status)}</b>${state ? ` · ${escapeHtml(entryNoteText(state))}` : ""}`,
  ];
  if (plan) {
    lines.push(
      `📌 Entry ${inr(plan.entry)} (skip above ${inr(plan.buyZoneHigh)}) · SL ${inr(plan.stop)} (-${plan.riskPercent.toFixed(1)}%) · T1 ${inr(plan.target1)} · T2 ${inr(plan.target2)}`,
    );
  }
  return lines.join("\n");
}

export function buildStateChangeMessage(events: StateChangeEvent[], payload: ScannerPayload, test = false): string {
  const day = payload.candleTimestamp
    ? new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "2-digit", month: "short", year: "numeric" }).format(payload.candleTimestamp)
    : payload.sessionDateKey;
  const lines = [
    `${test ? "[TEST] " : ""}🚨 <b>${escapeHtml(ALERT_BRAND)} – State change alert</b>`,
    `📅 ${escapeHtml(day)} · Breadth ${payload.breadth.percent == null ? "N/A" : `${payload.breadth.percent}%`}`,
    ...events.map((event, i) => eventLine(i + 1, event)),
    `📢 <b>Telegram:</b> ${TELEGRAM_CHANNEL}`,
    `🌐 <b>Website:</b> ${WEBSITE}`,
    escapeHtml(HORIZON_RESEARCH_NOTE),
    "<i>Rule-based technical research alert, not investment advice. Verify live prices before acting.</i>",
  ];
  return lines.join("\n\n");
}
