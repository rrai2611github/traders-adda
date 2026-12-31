import test from "node:test";
import assert from "node:assert/strict";
import { resolveBuyStatus, resolveShortStatus, resolveStockStatus, sameStockStatus } from "../src/lib/screen/stockStatus.ts";

const AT = Date.parse("2026-05-20T04:00:00.000Z");

const base = {
  key: "TEST",
  symbol: "TEST",
  name: "Test Ltd",
  price: 100,
  changePercent: 1,
  turnoverCr: 20,
  mcap: 500,
  rs: 90,
  ext: 3,
  vs50: 10,
  vs200: 25,
  fromHigh: 5,
  exitReason: null,
  stage: "forming",
  oscillatorScore: {
    score: 12,
    bearish: 1,
    levels: { entry: 101, buyZoneHigh: 103, stop: 96, target1: 111, target2: 116, riskPercent: 4.95, atr: 2, swingLow20: 96, swingLow50: 93 },
  },
  quoteTimestamp: AT,
  candleTimestamp: AT,
  dataIssue: null,
};

const row = (overrides = {}) => ({ ...base, ...overrides, key: overrides.symbol ?? base.symbol });

test("same stock, breadth and horizon always produce the same status", () => {
  const first = resolveBuyStatus(row(), 60, "short", AT);
  const again = resolveStockStatus({ row: row(), breadthPercent: 60, side: "buy", horizon: "short", updatedAt: AT });
  assert.equal(sameStockStatus(first, again), true);
  assert.equal(first.key, again.key);
  assert.equal(first.displayLabel, again.displayLabel);
  assert.equal(first.displayLabel, `${first.label} · short term`);
  assert.ok(first.plan);
});

test("horizon differences are explicit, not contradictory", () => {
  const short = resolveBuyStatus(row(), 60, "short", AT);
  const long = resolveBuyStatus(row({ fromHigh: 30 }), 60, "long", AT);
  assert.equal(short.horizon, "short");
  assert.equal(long.horizon, "long");
  assert.match(short.displayLabel, / · short term$/);
  assert.match(long.displayLabel, / · long term$/);
  assert.equal(sameStockStatus(short, long), false);
});

test("stale rows get one Avoid status with the same limitation everywhere", () => {
  const status = resolveBuyStatus(row({ dataIssue: "Stale quote for this session." }), 60, "short", AT);
  assert.equal(status.key, "avoid");
  assert.equal(status.label, "Avoid");
  assert.equal(status.dataIssue, "Stale quote for this session.");
  assert.equal(status.plan, null);
  assert.match(status.detail, /Data not fresh/);
});

test("short side stays a separate status namespace", () => {
  const weak = row({ changePercent: -2, rs: 25, vs50: -5, vs200: -8, oscillatorScore: { score: 12, bearish: 10, levels: null } });
  const status = resolveShortStatus(weak, 40, AT);
  assert.equal(status.side, "short");
  assert.equal(status.horizon, null);
  assert.equal(status.displayLabel, "Short ready");
  assert.equal(sameStockStatus(status, resolveBuyStatus(weak, 40, "short", AT)), false);
});
