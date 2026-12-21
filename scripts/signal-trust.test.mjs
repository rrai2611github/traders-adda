import test from "node:test";
import assert from "node:assert/strict";
import { rowSignalDataIssue, scanDataIssue } from "../src/lib/screen/signalTrust.ts";

const SESSION = "2026-05-20"; // IST date key
const BASE = Date.parse("2026-05-20T04:00:00.000Z"); // 09:30 IST
const ROW = { symbol: "TEST", quoteTimestamp: BASE, candleTimestamp: BASE };

function input(overrides = {}) {
  return {
    updatedAt: BASE,
    sessionDateKey: SESSION,
    marketOpen: false,
    sourceId: "market-feed",
    dataQuality: {},
    refreshFailure: null,
    ...overrides,
  };
}

test("fresh row passes when quote/candle match session", () => {
  assert.equal(rowSignalDataIssue(ROW, input(), BASE + 60_000), null);
});

test("stale scan is blocked", () => {
  const issue = scanDataIssue(input({ updatedAt: BASE - 30 * 60_000, marketOpen: false }), BASE);
  assert.match(issue ?? "", /older than the last closed-session refresh/);
});

test("refresh failure blocks signal", () => {
  const issue = rowSignalDataIssue(ROW, input({ refreshFailure: { message: "timeout" } }), BASE + 60_000);
  assert.match(issue ?? "", /Latest refresh failed/);
});

test("missing quote timestamp blocks signal", () => {
  const issue = rowSignalDataIssue({ ...ROW, quoteTimestamp: null }, input({ marketOpen: true }), BASE + 60_000);
  assert.match(issue ?? "", /Quote timestamp missing/);
});

test("delayed quote blocks signal during market hours", () => {
  const issue = rowSignalDataIssue({ ...ROW, quoteTimestamp: BASE - 10 * 60_000 }, input({ marketOpen: true, updatedAt: BASE + 60_000 }), BASE + 60_000);
  assert.match(issue ?? "", /delayed\/stale/);
});

test("missing or wrong-session candle blocks signal", () => {
  assert.match(rowSignalDataIssue({ ...ROW, candleTimestamp: null }, input(), BASE + 60_000) ?? "", /Last daily candle is missing/);
  const prevDay = Date.parse("2026-05-19T10:00:00.000Z");
  assert.match(rowSignalDataIssue({ ...ROW, candleTimestamp: prevDay }, input(), BASE + 60_000) ?? "", /not from the current scan session/);
});

test("fallback/excluded/truncated history blocks symbol", () => {
  const fallback = rowSignalDataIssue(ROW, input({ dataQuality: { historyFallback: ["TEST"] } }), BASE + 60_000);
  assert.match(fallback ?? "", /stale fallback history/);

  const excluded = rowSignalDataIssue(ROW, input({ dataQuality: { excluded: [{ symbol: "TEST", reason: "Bad OHLC" }] } }), BASE + 60_000);
  assert.match(excluded ?? "", /History excluded/);

  const truncated = rowSignalDataIssue(ROW, input({ dataQuality: { truncated: [{ symbol: "TEST", lastInvalidSession: "2026-05-10" }] } }), BASE + 60_000);
  assert.match(truncated ?? "", /truncated after bad OHLC/);
});

test("simulated data is never actionable", () => {
  assert.match(rowSignalDataIssue(ROW, input({ sourceId: "mock" }), BASE + 60_000) ?? "", /Simulated data/);
});
