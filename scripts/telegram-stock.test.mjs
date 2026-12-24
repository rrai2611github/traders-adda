import test from "node:test";
import assert from "node:assert/strict";
import { buildStockAnalysisTelegramMessage } from "../src/lib/alerts/stockTelegram.ts";

const row = {
  key: "AAA:forming",
  symbol: "AAA",
  name: "A&B <Industries>",
  liquid: true,
  series: "EQ",
  price: 100,
  changePercent: 1,
  rs: 90,
  ext: 3,
  vs50: 10,
  vs200: 25,
  fromHigh: 5,
  turnoverCr: 20,
  pivotPrice: 98,
  stage: "forming",
  exitReason: null,
  screens: ["Blue sky"],
  paRating: { score: 82, grade: "A" },
  riskFlags: [],
  oscillatorScore: {
    score: 12,
    levels: {
      entry: 101,
      buyZoneHigh: 103,
      stop: 96,
      target1: 111,
      target2: 116,
      riskPercent: 4.95,
      atr: 2,
      swingLow20: 95,
      swingLow50: 92,
    },
  },
};

const scan = {
  updatedAt: Date.parse("2026-12-12T10:00:00Z"),
  sessionDateKey: "2026-12-12",
  source: { id: "yahoo", label: "Delayed market feed", isRealtime: false },
  rows: [row],
};

test("stock Telegram brief uses canonical short status, trigger state, sizing and odds", () => {
  const message = buildStockAnalysisTelegramMessage(scan, "aaa");
  assert.match(message, /A&amp;B &lt;Industries&gt;/);
  assert.match(message, /Delayed market feed/);
  assert.match(message, /Buy ready · short/);
  assert.match(message, /9\/9 checks pass/);
  assert.match(message, /₹100\.00/);
  assert.match(message, /Short-term reference levels \(not a recommendation\)/);
  assert.match(message, /Trigger ₹101\.00/);
  assert.match(message, /1\.0% below the trigger/);
  assert.match(message, /Reference size: \d+ shares/);
  assert.match(message, /168 past trades/);
  assert.match(message, /Reference levels, not a recommendation/);
  assert.match(message, /not investment advice/);
});

test("stale row suppresses the plan and states the freshness limitation", () => {
  const staleScan = {
    ...scan,
    rows: [{ ...row, dataIssue: "Quote is delayed/stale." }],
  };
  const message = buildStockAnalysisTelegramMessage(staleScan, "AAA");
  assert.match(message, /Data not fresh: Quote is delayed\/stale\./);
  assert.match(message, /No short-term reference plan/);
  assert.doesNotMatch(message, /Reference size:/);
  assert.doesNotMatch(message, /Trigger ₹/);
});

test("stock Telegram brief refuses symbols without a liquid current scan row", () => {
  assert.throws(() => buildStockAnalysisTelegramMessage(scan, "MISSING"), /No current liquid scan analysis/);
});
