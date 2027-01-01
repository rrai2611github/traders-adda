import test from "node:test";
import assert from "node:assert/strict";
import { buildDashboardCalls } from "../src/lib/signalCalls/dashboardCalls.ts";

const AT = Date.parse("2026-05-20T04:00:00.000Z");
const DAY = "2026-05-20";

const base = {
  key: "BASE",
  symbol: "BASE",
  name: "Base Ltd",
  sector: "Information Technology",
  price: 100,
  changePercent: 1,
  turnoverCr: 20,
  mcap: 500,
  rs: 90,
  ext: 3,
  vs50: 10,
  vs200: 25,
  fromHigh: 5,
  aboveLow: 8,
  coil: 2,
  dry: 1,
  obv: 0.5,
  udBase: 0.6,
  baseWk: 8,
  baseDepth: 12,
  listedWk: 9,
  level: 98,
  pivotPrice: 98,
  stage: "forming",
  squats: 0,
  failedPokes: 0,
  baseStartTimestamp: AT - 86_400_000,
  breakoutReturn: null,
  exitReason: null,
  exitTimestamp: null,
  breakoutVolume: 1.5,
  closeInRange: 1,
  breakoutTimestamp: null,
  entryRs: 90,
  history: { all: null },
  badges: [],
  screens: [],
  rpciApprox: null,
  momentum: null,
  oscillatorScore: {
    score: 12,
    bearish: 1,
    levels: { entry: 101, buyZoneHigh: 103, stop: 96, target1: 111, target2: 116, riskPercent: 4.95, atr: 2, swingLow20: 96, swingLow50: 93 },
  },
  rsiEdge: null,
  quoteTimestamp: AT,
  candleTimestamp: AT,
  dataIssue: null,
};

const row = (overrides) => ({ ...base, ...overrides, key: overrides.symbol ?? base.symbol });

test("dashboard calls cover Top 10 Research and every selectable horizon, with real plans", () => {
  const calls = buildDashboardCalls({
    rows: [row({ symbol: "GOOD" })],
    breadthPercent: 60,
    sessionDateKey: DAY,
    calledAt: AT,
    isLive: false,
  });
  const research = calls.filter((call) => call.surface === "top-10-research");
  const qualifies = calls.filter((call) => call.surface === "qualifies");
  assert.equal(research.length, 1);
  assert.equal(research[0].stop, null);
  assert.equal(research[0].start, "same-session");
  assert.equal(research[0].checks.length, research[0].total);
  assert.equal(research[0].checks.filter((check) => check.pass).length, research[0].passed);
  assert.equal(research[0].rating, Math.round((research[0].passed / research[0].total) * 100));
  assert.deepEqual([...new Set(qualifies.map((call) => (call.statusLabel.split(" · ").pop() ?? "")))].sort(), ["long term", "mid term", "short term"]);
  for (const call of qualifies) {
    assert.ok(call.buy != null && call.stop != null && call.target1 != null);
    assert.equal(call.sessionDate, DAY);
    assert.ok(call.dataAsOf);
    assert.equal(call.checks.length, call.total);
    assert.equal(call.checks.filter((check) => check.pass).length, call.passed);
  }
});

test("stale rows are never saved as calls", () => {
  const calls = buildDashboardCalls({
    rows: [row({ symbol: "STALE", dataIssue: "Stale quote for this session." })],
    breadthPercent: 60,
    sessionDateKey: DAY,
    calledAt: AT,
    isLive: false,
  });
  assert.deepEqual(calls, []);
});

test("live scans are recorded as next-session calls", () => {
  const calls = buildDashboardCalls({
    rows: [row({ symbol: "GOOD" })],
    breadthPercent: 60,
    sessionDateKey: DAY,
    calledAt: AT,
    isLive: true,
  });
  assert.ok(calls.length > 0);
  assert.ok(calls.every((call) => call.start === "next-session"));
});
