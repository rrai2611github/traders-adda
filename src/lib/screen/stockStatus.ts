import type { ScanRow } from "../../hooks/useScreenScan.ts";
import type { BuyingStatus, RatedCheck } from "./buyingStatus.ts";
import { horizonBuySignal, type BuyHorizon, type HorizonPlan, type NoTrade } from "./horizonSignal.ts";
import { formatDataAsOf } from "./signalTrust.ts";
import { currentScanShortSellingStatus, type ShortSellingStatus } from "./shortSellingStatus.ts";

/**
 * One status per stock, side and horizon. Every surface must get its label,
 * checks and plan from here so Today, Research, emails, the drawer and the
 * saved call history cannot disagree about what the same scan showed.
 */
export type StatusSide = "buy" | "short";

export interface ResolvedBuyStatus {
  side: "buy";
  horizon: BuyHorizon;
  /** Breadth used by the checks, so a cached resolution can be verified against the caller's inputs. */
  breadthPercent: number | null;
  symbol: string;
  key: BuyingStatus["key"];
  label: BuyingStatus["label"];
  /** Label with the horizon attached, so short/mid/long differences are explicit. */
  displayLabel: string;
  rating: number;
  passed: number;
  total: number;
  failed: string[];
  detail: string;
  checks: RatedCheck[];
  status: BuyingStatus;
  plan: HorizonPlan | null;
  noTrade: NoTrade | null;
  dataIssue: string | null;
  dataAsOf: string;
}

export interface ResolvedShortStatus {
  side: "short";
  horizon: null;
  symbol: string;
  key: ShortSellingStatus["key"];
  label: ShortSellingStatus["label"];
  displayLabel: string;
  rating: number;
  passed: number;
  total: number;
  failed: string[];
  detail: string;
  checks: RatedCheck[];
  status: ShortSellingStatus;
  plan: null;
  noTrade: NoTrade | null;
  dataIssue: string | null;
  dataAsOf: string;
}

export type ResolvedStockStatus = ResolvedBuyStatus | ResolvedShortStatus;

export interface ResolveStatusInput {
  row: ScanRow;
  breadthPercent: number | null;
  side?: StatusSide;
  horizon?: BuyHorizon;
  updatedAt?: number;
}

/** The short-horizon buy status is the headline status used by Top 10, emails and badges. */
export const HEADLINE_HORIZON: BuyHorizon = "short";

export function resolveBuyStatus(
  row: ScanRow,
  breadthPercent: number | null,
  horizon: BuyHorizon = HEADLINE_HORIZON,
  updatedAt?: number,
): ResolvedBuyStatus {
  const signal = horizonBuySignal(row, horizon, breadthPercent);
  const status = signal.status;
  const dataIssue = row.dataIssue?.trim() || null;
  const detail = dataIssue
    ? `Data not fresh: ${dataIssue}`
    : signal.noTrade?.detail || status.detail;
  const normalized: BuyingStatus = { ...status, detail };
  return {
    side: "buy",
    horizon,
    breadthPercent,
    symbol: row.symbol,
    key: normalized.key,
    label: normalized.label,
    displayLabel: `${normalized.label} · ${horizon === "short" ? "short term" : horizon === "mid" ? "mid term" : "long term"}`,
    rating: normalized.rating,
    passed: normalized.passed,
    total: normalized.total,
    failed: normalized.failed,
    detail: normalized.detail,
    checks: normalized.checks,
    status: normalized,
    plan: signal.plan,
    noTrade: signal.noTrade,
    dataIssue,
    dataAsOf: formatDataAsOf(row, updatedAt),
  };
}

export function resolveShortStatus(
  row: ScanRow,
  breadthPercent: number | null,
  updatedAt?: number,
): ResolvedShortStatus {
  const status = currentScanShortSellingStatus(row, breadthPercent);
  const dataIssue = row.dataIssue?.trim() || null;
  const detail = dataIssue ? `Data not fresh: ${dataIssue}` : status.detail;
  const normalized: ShortSellingStatus = { ...status, detail };
  return {
    side: "short",
    horizon: null,
    symbol: row.symbol,
    key: normalized.key,
    label: normalized.label,
    displayLabel: normalized.label,
    rating: normalized.rating,
    passed: normalized.passed,
    total: normalized.total,
    failed: normalized.failed,
    detail: normalized.detail,
    checks: normalized.checks,
    status: normalized,
    plan: null,
    noTrade: null,
    dataIssue,
    dataAsOf: formatDataAsOf(row, updatedAt),
  };
}

export function resolveStockStatus(input: ResolveStatusInput): ResolvedStockStatus {
  const { row, breadthPercent, side = "buy", horizon = HEADLINE_HORIZON, updatedAt } = input;
  return side === "short"
    ? resolveShortStatus(row, breadthPercent, updatedAt)
    : resolveBuyStatus(row, breadthPercent, horizon, updatedAt);
}

/**
 * Returns the server-resolved status when it was produced for the same stock,
 * horizon, breadth, freshness and data timestamp; otherwise resolves locally
 * with the exact same rules. Every surface therefore shows one canonical verdict.
 */
export function canonicalBuyStatus(input: ResolveStatusInput): ResolvedBuyStatus {
  const { row, breadthPercent, side = "buy", horizon = HEADLINE_HORIZON, updatedAt } = input;
  const server = row.researchStatus;
  if (side === "buy" && server && server.horizon === horizon
      && server.breadthPercent === breadthPercent
      && server.dataIssue === (row.dataIssue?.trim() || null)
      && (updatedAt == null || server.dataAsOf === formatDataAsOf(row, updatedAt))) {
    return server;
  }
  return resolveBuyStatus(row, breadthPercent, horizon, updatedAt);
}

/** True only when two resolutions describe the same decision for the same stock and session. */
export function sameStockStatus(left: ResolvedStockStatus, right: ResolvedStockStatus): boolean {
  return left.key === right.key
    && left.side === right.side
    && left.horizon === right.horizon
    && left.displayLabel === right.displayLabel
    && left.passed === right.passed
    && left.total === right.total
    && left.dataIssue === right.dataIssue
    && left.dataAsOf === right.dataAsOf;
}

/** True when two horizon plans describe the same tradeable levels. */
export function sameStockPlan(left: HorizonPlan | null, right: HorizonPlan | null): boolean {
  if (!left || !right) return left === right;
  return left.entry === right.entry
    && left.buyZoneHigh === right.buyZoneHigh
    && left.stop === right.stop
    && left.target1 === right.target1
    && left.target2 === right.target2
    && left.riskPercent === right.riskPercent;
}
