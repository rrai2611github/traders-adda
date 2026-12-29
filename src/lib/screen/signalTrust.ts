import { istDateKey } from "../market/marketHours.ts";
import type { ScanRow, ScreenScan } from "../../hooks/useScreenScan.ts";

export interface ScanFreshnessInput {
  updatedAt: number;
  sessionDateKey: string;
  marketOpen: boolean;
  sourceId: string;
  dataQuality?: ScreenScan["dataQuality"];
  refreshFailure?: ScreenScan["refreshFailure"];
}

/** Freshness windows shared with the methodology guide, so the printed numbers cannot drift from the check. */
export const MAX_SCAN_AGE_MS = 3 * 60_000;
export const MAX_CLOSED_SCAN_AGE_MS = 20 * 60_000;
export const MAX_QUOTE_AGE_MS = 5 * 60_000;

function ageIssue(input: ScanFreshnessInput, now: number): string | null {
  if (input.sourceId === "mock") return "Simulated data (not live market data).";
  if (!Number.isFinite(input.updatedAt) || input.updatedAt > now + MAX_QUOTE_AGE_MS) {
    return "Scan timestamp is invalid.";
  }
  const maxAge = input.marketOpen ? MAX_SCAN_AGE_MS : MAX_CLOSED_SCAN_AGE_MS;
  if (now - input.updatedAt > maxAge) {
    return input.marketOpen ? "Scan is stale; wait for the next refresh." : "Scan is older than the last closed-session refresh.";
  }
  if (input.refreshFailure?.message) {
    return `Latest refresh failed (${input.refreshFailure.message}); showing last saved scan.`;
  }
  return null;
}

/**
 * Data issue that makes a row unsafe to label as a ready/watch signal.
 * Null means the scan and the row's price history are fresh enough to evaluate.
 */
export function rowSignalDataIssue(row: Pick<ScanRow, "symbol" | "quoteTimestamp" | "candleTimestamp">, input: ScanFreshnessInput, now: number): string | null {
  const scanIssue = ageIssue(input, now);
  if (scanIssue) return scanIssue;

  const candleTs = row.candleTimestamp ?? null;
  if (candleTs == null || !Number.isFinite(candleTs)) return "Last daily candle is missing.";
  if (istDateKey(candleTs) !== input.sessionDateKey) return "Last daily candle is not from the current scan session.";

  const quoteTs = row.quoteTimestamp ?? null;
  if (quoteTs == null || !Number.isFinite(quoteTs)) return "Quote timestamp missing; price freshness unverified.";
  if (istDateKey(quoteTs) !== input.sessionDateKey || quoteTs > now + MAX_QUOTE_AGE_MS) return "Quote is not from the current scan session.";
  if (input.marketOpen && now - quoteTs > MAX_QUOTE_AGE_MS) return "Quote is delayed/stale.";

  const fallback = input.dataQuality?.historyFallback;
  if (fallback?.includes(row.symbol)) return "Using stale fallback history after a refresh failure.";
  const excluded = input.dataQuality?.excluded?.find((item) => item.symbol === row.symbol);
  if (excluded) return `History excluded: ${excluded.reason}`;
  const truncated = input.dataQuality?.truncated?.find((item) => item.symbol === row.symbol);
  if (truncated) return `History was truncated after bad OHLC (${truncated.lastInvalidSession}); recent data needs verification.`;
  return null;
}

export function formatDataAsOf(row: Pick<ScanRow, "quoteTimestamp" | "candleTimestamp">, updatedAt?: number): string {
  const parts: string[] = [];
  if (typeof row.candleTimestamp === "number" && Number.isFinite(row.candleTimestamp)) {
    parts.push(`candle ${new Date(row.candleTimestamp).toLocaleDateString("en-IN", { day: "2-digit", month: "short", timeZone: "Asia/Kolkata" })}`);
  }
  if (typeof row.quoteTimestamp === "number" && Number.isFinite(row.quoteTimestamp)) {
    parts.push(`quote ${new Date(row.quoteTimestamp).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" })} IST`);
  }
  if (!parts.length && typeof updatedAt === "number" && Number.isFinite(updatedAt)) {
    parts.push(`scan ${new Date(updatedAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" })} IST`);
  }
  return parts.join(" · ") || "data time unavailable";
}

export function scanDataIssue(input: ScanFreshnessInput, now: number): string | null {
  if (input.sourceId === "mock") return "Simulated data (not live market data).";
  if (!Number.isFinite(input.updatedAt) || input.updatedAt > now + MAX_QUOTE_AGE_MS) return "Scan timestamp is invalid.";
  const maxAge = input.marketOpen ? MAX_SCAN_AGE_MS : MAX_CLOSED_SCAN_AGE_MS;
  if (now - input.updatedAt > maxAge) return input.marketOpen ? "Scan is stale; wait for the next refresh." : "Scan is older than the last closed-session refresh.";
  if (input.refreshFailure?.message) return `Latest refresh failed (${input.refreshFailure.message}); showing last saved scan.`;
  return null;
}
