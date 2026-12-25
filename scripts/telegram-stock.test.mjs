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

test("stock Telegram brief uses canonical status, levels, sizing, odds and links", () => {
  const message = buildStockAnalysisTelegramMessage(scan, "aaa");
  assert.match(message, /AAA – STOCK ANALYSIS/);
  assert.match(message, /A&amp;B &lt;Industries&gt; \| NSE: AAA/);
  assert.match(message, /MARKET STATUS: 🟢 BUY READY/);
  assert.match(message, /Technical Checks: 9\/9 Passed/);
  assert.match(message, /Failed Check: None/);
  assert.match(message, /CMP: ₹100\.00 \(\+1\.00%\)/);
  assert.match(message, /Delayed Feed/);
  assert.match(message, /Entry Trigger: ₹101\.00/);
  assert.match(message, /Stop Loss: ₹96\.00 \(-4\.95%\)/);
  assert.match(message, /Target 1: ₹111\.00/);
  assert.match(message, /Target 2: ₹116\.00/);
  assert.match(message, /Avoid Chasing Above: ₹103\.00/);
  assert.match(message, /Reference Quantity: \d+ shares/);
  assert.match(message, /Capital Required: Approx\. ₹/);
  assert.match(message, /Maximum Planned Risk: ₹1,000\.00/);
  assert.match(message, /Based on 168 historical trades/);
  assert.match(message, /T1 Hit: 34%/);
  assert.match(message, /TRADERS ADDA VIEW: BUY READY/);
  assert.match(message, /https:\/\/t\.me\/TradersAddaByRR/);
  assert.match(message, /https:\/\/traderspro\.trade\//);
  assert.match(message, /Technical research for educational purposes only/);
  assert.match(message, /not buy\/sell recommendations/);
});

test("stale row suppresses the plan and states the freshness limitation", () => {
  const staleScan = {
    ...scan,
    rows: [{ ...row, dataIssue: "Quote is delayed/stale." }],
  };
  const message = buildStockAnalysisTelegramMessage(staleScan, "AAA");
  assert.match(message, /MARKET STATUS: 🔴 AVOID/);
  assert.match(message, /No reference plan available/);
  assert.match(message, /Data not fresh/);
  assert.match(message, /Quote is delayed\/stale\./);
  assert.match(message, /TRADERS ADDA VIEW: AVOID \/ NO TRADE/);
  assert.doesNotMatch(message, /Entry Trigger:/);
  assert.doesNotMatch(message, /Reference Quantity:/);
  assert.match(message, /https:\/\/t\.me\/TradersAddaByRR/);
  assert.match(message, /https:\/\/traderspro\.trade\//);
});

test("stock Telegram brief refuses symbols without a liquid current scan row", () => {
  assert.throws(() => buildStockAnalysisTelegramMessage(scan, "MISSING"), /No current liquid scan analysis/);
});
