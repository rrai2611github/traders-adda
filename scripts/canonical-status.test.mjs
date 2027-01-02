import test from "node:test";
import assert from "node:assert/strict";
import { buildStockAnalysisTelegramMessage } from "../src/lib/alerts/stockTelegram.ts";
import { buildAlertTable, buildScannerAlert } from "../src/lib/alerts/scannerAlert.ts";
import { buildDashboardCalls } from "../src/lib/signalCalls/dashboardCalls.ts";
import { rankBuyIdeas, rankTopRatedResearch } from "../src/lib/screen/commandCenter.ts";
import { shortStatusLabel } from "../src/lib/screen/tradeStatus.ts";
import {
  canonicalBuyStatus,
  HEADLINE_HORIZON,
  resolveBuyStatus,
  resolveStockStatus,
  sameStockPlan,
  sameStockStatus,
} from "../src/lib/screen/stockStatus.ts";

const AT = Date.parse("2026-05-20T04:00:00.000Z");
const DAY = "2026-05-20";
const BREADTH = 60;
const NO_TOP_PICKS = { breadth50: BREADTH, picks: [] };
const APP_PICK = {
  symbol: "AAA",
  tag: "broke",
  buy: 100,
  stop: 88,
  analysis: {
    status: "Buy now",
    headline: "Buy plan ready: it just broke out.",
    plan: { stopPercent: 12, targets: null },
  },
};
const APP_PICKS = { breadth50: BREADTH, picks: [APP_PICK] };

const base = {
  key: "AAA",
  symbol: "AAA",
  name: "AAA Industries",
  liquid: true,
  series: "EQ",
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
  riskFlags: [],
  paRating: { status: "rated", score: 85, grade: "A", label: "Strong", raw: 85, components: [], deductions: [] },
};

const row = (overrides = {}) => ({ ...base, ...overrides, key: overrides.symbol ?? base.symbol });
const statusInput = (r, horizon = HEADLINE_HORIZON, updatedAt = AT) => ({
  row: r,
  breadthPercent: BREADTH,
  horizon,
  updatedAt,
});

test("one fresh row produces one canonical status across API rows, resolver, calls and Telegram brief", () => {
  const fresh = row();
  // Mirrors what /api/market/screen attaches to every row in its response.
  const serverRow = { ...fresh, researchStatus: resolveBuyStatus(fresh, BREADTH, HEADLINE_HORIZON, AT) };
  const canonical = canonicalBuyStatus(statusInput(serverRow));
  const direct = resolveBuyStatus(fresh, BREADTH, HEADLINE_HORIZON, AT);
  const viaStockStatus = resolveStockStatus(statusInput(fresh));

  assert.ok(sameStockStatus(serverRow.researchStatus, canonical));
  assert.ok(sameStockStatus(canonical, direct));
  assert.ok(sameStockStatus(canonical, viaStockStatus));
  assert.ok(sameStockPlan(canonical.plan, direct.plan));
  assert.equal(canonical.displayLabel, `Buy ready · short term`);
  assert.equal(canonical.breadthPercent, BREADTH);
  assert.equal(canonical.dataAsOf, direct.dataAsOf);
  assert.ok(canonical.plan);

  // Ranking and saved calls use the identical resolution.
  assert.equal(rankTopRatedResearch([serverRow], BREADTH)[0].status.label, canonical.label);
  const shortIdea = rankBuyIdeas([serverRow], "short", BREADTH)[0];
  assert.equal(`${shortIdea.signal.status.label} · short term`, canonical.displayLabel);
  assert.ok(sameStockPlan(shortIdea.signal.plan, canonical.plan));
  const calls = buildDashboardCalls({ rows: [serverRow], breadthPercent: BREADTH, sessionDateKey: DAY, calledAt: AT, isLive: false });
  const shortCall = calls.find((c) => c.surface === "qualifies" && c.horizon === "short");
  assert.ok(shortCall);
  assert.equal(shortCall.statusLabel, canonical.displayLabel);
  assert.equal(shortCall.statusKey, canonical.key);
  assert.equal(shortCall.dataAsOf, canonical.dataAsOf);
  assert.equal(shortCall.buy, canonical.plan.entry);
  assert.equal(shortCall.stop, canonical.plan.stop);
  assert.equal(shortCall.target1, canonical.plan.target1);
  assert.equal(shortCall.target2, canonical.plan.target2);

  const brief = buildStockAnalysisTelegramMessage({ updatedAt: AT, sessionDateKey: DAY, source: { label: "Delayed market feed" }, rows: [serverRow] }, "AAA", APP_PICKS);
  assert.match(brief, /TRADERS ADDA PICK #1/);
  assert.match(brief, /Buy plan ready: it just broke out/);
  assert.doesNotMatch(brief, /Short term checklist|Status by horizon|Avoid|reference levels/i);
  assert.match(brief, /https:\/\/t\.me\/TradersAddaByRR/);
  assert.match(brief, /https:\/\/traderspro\.trade\//);
});

test("horizon and side differences are explicit, not silently conflated", () => {
  const fresh = row();
  const short = resolveBuyStatus(fresh, BREADTH, "short", AT);
  const mid = resolveBuyStatus(fresh, BREADTH, "mid", AT);
  const long = resolveBuyStatus(fresh, BREADTH, "long", AT);
  assert.equal(short.displayLabel, "Buy ready · short term");
  assert.equal(mid.displayLabel, `${mid.label} · mid term`);
  assert.equal(long.displayLabel, `${long.label} · long term`);
  assert.equal(sameStockStatus(short, mid), false);
  assert.equal(sameStockStatus(short, long), false);
  assert.ok(!sameStockPlan(short.plan, mid.plan));
});

test("stale rows suppress the plan everywhere and cannot be saved as frozen calls", () => {
  const stale = row({ dataIssue: "Quote is delayed/stale." });
  const serverRow = { ...stale, researchStatus: resolveBuyStatus(stale, BREADTH, HEADLINE_HORIZON, AT) };
  const status = canonicalBuyStatus(statusInput(serverRow));
  assert.equal(status.key, "avoid");
  assert.equal(status.displayLabel, "Avoid · short term");
  assert.equal(status.plan, null);
  assert.match(status.detail, /Data not fresh/);
  assert.equal(sameStockStatus(status, resolveBuyStatus(row(), BREADTH, HEADLINE_HORIZON, AT)), false);
  assert.deepEqual(buildDashboardCalls({ rows: [serverRow], breadthPercent: BREADTH, sessionDateKey: DAY, calledAt: AT, isLive: false }), []);
  const brief = buildStockAnalysisTelegramMessage({ updatedAt: AT, sessionDateKey: DAY, source: { label: "Delayed market feed" }, rows: [serverRow] }, "AAA", NO_TOP_PICKS);
  assert.match(brief, /NO TRADERS ADDA PICK TODAY/);
  assert.doesNotMatch(brief, /Buy plan ready|Short term checklist|Status by horizon/);
  assert.doesNotMatch(brief, /Entry ₹/);
});

test("a stale server-resolved status is ignored in favour of a fresh local resolution", () => {
  const fresh = row();
  const mismatched = {
    ...fresh,
    researchStatus: { ...resolveBuyStatus(fresh, 20, HEADLINE_HORIZON, AT), breadthPercent: 20 },
  };
  const resolved = canonicalBuyStatus(statusInput(mismatched));
  assert.equal(resolved.breadthPercent, BREADTH);
  assert.ok(sameStockStatus(resolved, resolveBuyStatus(fresh, BREADTH, HEADLINE_HORIZON, AT)));

  const olderStatus = { ...mismatched, researchStatus: resolveBuyStatus(fresh, BREADTH, HEADLINE_HORIZON, AT - 86_400_000) };
  assert.equal(canonicalBuyStatus(statusInput(olderStatus)).dataAsOf, resolveBuyStatus(fresh, BREADTH, HEADLINE_HORIZON, AT).dataAsOf);
});

test("scanner digest and email/image status labels match the canonical short-horizon vocabulary", () => {
  const expected = {
    "buy-ready": "Buy ready · short term",
    watch: "Watch · short term",
    extended: "Extended · short term",
    avoid: "Avoid · short term",
  };
  for (const [key, label] of Object.entries(expected)) {
    assert.equal(shortStatusLabel(key), label);
  }
  assert.equal(shortStatusLabel("short-ready"), "Short ready");
  const makeScannerRow = (symbol) => {
    const checks = ["breadth", "liquid", "rs", "score", "trend", "notExtended", "risk", "pattern"].map((k) => ({ key: k, pass: true }));
    return {
      symbol, name: `${symbol} Ltd`, candleTimestamp: AT, close: 100, changePercent: 1, volume: 1000, values: {},
      price: 100, livePercent: null, rs: 90, turnoverCr: 20, passesFloor: true, score: 12,
      readiness: {
        checks, passed: checks.length, buyReady: true, setupReady: true,
        plan: { entry: 101, buyZoneHigh: 103, stop: 96, target1: 111, target2: 116, riskPercent: 4.95, highWinTarget: 106, highWinStop: 98, basis: "Swing" },
      },
    };
  };
  const payload = {
    mode: "completed", provisional: false, updatedAt: AT, sessionDateKey: DAY, candleTimestamp: AT, scanned: 100,
    breadth: { percent: BREADTH, above: 60, covered: 100 },
    results: { leader: [makeScannerRow("AAA")], fall4: [], ath: [] },
  };
  const table = buildAlertTable(payload, null, { recommendationsOnly: true });
  assert.equal(table.rows[0].statusLabel, shortStatusLabel("buy-ready"));
  const text = buildScannerAlert(payload, null);
  assert.match(text, /TRADERS ADDA – DAILY SCANNER PICKS/);
  assert.match(text, /TOP 1 STOCK TO TRACK/);
  assert.match(text, /🟢 BUY READY/);
  assert.match(text, /https:\/\/t\.me\/TradersAddaByRR/);
  assert.match(text, /https:\/\/traderspro\.trade\//);
});
