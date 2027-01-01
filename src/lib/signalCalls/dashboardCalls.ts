import type { ScanRow } from "../../hooks/useScreenScan.ts";
import { rankBuyIdeas, rankTopRatedResearch } from "../screen/commandCenter.ts";
import { canonicalBuyStatus } from "../screen/stockStatus.ts";
import { makeCall, type SignalCall } from "./callLog.ts";

export interface DashboardCallsInput {
  rows: ReadonlyArray<ScanRow>;
  breadthPercent: number | null;
  sessionDateKey: string;
  calledAt: number;
  isLive: boolean;
}

/**
 * The calls that the Today surfaces can put in front of members for one scan.
 * Every label and plan comes from the canonical status resolver, so a saved
 * call matches the live surface that produced it. First-write-wins is handled
 * by the log; rows with a freshness issue are never saved as calls.
 */
export function buildDashboardCalls(input: DashboardCallsInput): SignalCall[] {
  const { rows, breadthPercent, sessionDateKey, calledAt, isLive } = input;
  const start = isLive ? "next-session" : "same-session";
  const calls: SignalCall[] = [];

  for (const { row } of rankTopRatedResearch(rows, breadthPercent).slice(0, 10)) {
    const status = canonicalBuyStatus({ row, breadthPercent, horizon: "short", updatedAt: calledAt });
    if (status.dataIssue || row.dataIssue || status.key === "avoid") continue;
    calls.push(makeCall({
      symbol: row.symbol,
      name: row.name,
      surface: "top-10-research",
      sessionDate: sessionDateKey,
      calledAt,
      start,
      statusLabel: status.displayLabel,
      statusKey: status.key,
      statusSide: status.side,
      horizon: status.horizon,
      statusReason: status.detail,
      price: row.price,
      buy: null,
      stop: null,
      target1: null,
      target2: null,
      rs: row.rs,
      breadth50: breadthPercent,
      passed: status.passed,
      total: status.total,
      rating: status.rating,
      checks: status.checks,
      dataAsOf: status.dataAsOf,
    }));
  }

  // "What qualifies today" shows real horizon plans. Record the top ideas for each selectable horizon once per status.
  const horizons = ["short", "mid", "long"] as const;
  for (const horizon of horizons) {
    for (const { row } of rankBuyIdeas(rows, horizon, breadthPercent).slice(0, 5)) {
      const status = canonicalBuyStatus({ row, breadthPercent, horizon, updatedAt: calledAt });
      if (!status.plan || status.dataIssue || row.dataIssue) continue;
      calls.push(makeCall({
        symbol: row.symbol,
        name: row.name,
        surface: "qualifies",
        sessionDate: sessionDateKey,
        calledAt,
        start,
        statusLabel: status.displayLabel,
        statusKey: status.key,
        statusSide: status.side,
        horizon: status.horizon,
        statusReason: status.detail,
        price: row.price,
        buy: status.plan.entry,
        stop: status.plan.stop,
        target1: status.plan.target1,
        target2: status.plan.target2,
        rs: row.rs,
        breadth50: breadthPercent,
        passed: status.passed,
        total: status.total,
        rating: status.rating,
        checks: status.checks,
        dataAsOf: status.dataAsOf,
      }));
    }
  }
  return calls;
}
