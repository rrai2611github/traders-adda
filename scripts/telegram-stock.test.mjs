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

test("stock Telegram brief is short, uses one canonical status and reference levels", () => {
  const message = buildStockAnalysisTelegramMessage(scan, "aaa");
  assert.match(message, /AAA – STOCK ANALYSIS/);
  assert.match(message, /A&amp;B &lt;Industries&gt; \| NSE: AAA/);
  assert.match(message, /Price ₹100\.00 \(\+1\.00%\)/);
  assert.match(message, /Delayed Feed/);
  assert.match(message, /🟢 <b>Status: Buy ready<\/b>/);
  assert.match(message, /☑️ 9 of 9 checks pass\./);
  assert.match(message, /<b>Where in the move<\/b>/);
  assert.match(message, /Pivot ₹98\.00/);
  assert.match(message, /<b>Chart strength<\/b>/);
  assert.match(message, /RS 90 · PA 82 \(A\)/);
  assert.match(message, /<b>Horizon status<\/b>/);
  assert.match(message, /Short term .*Buy ready \(\d+\/\d+\)/);
  assert.match(message, /Mid term .*(Buy ready|Watch|Extended|Avoid) \(\d+\/\d+\)/);
  assert.match(message, /Long term .*(Buy ready|Watch|Extended|Avoid) \(\d+\/\d+\)/);
  assert.match(message, /Entry ₹101\.00 · Stop ₹96\.00 \(−4\.95%\)/);
  assert.match(message, /T1 ₹111\.00 \(\+9\.90%\) · T2 ₹116\.00 \(\+14\.85%\)/);
  assert.match(message, /Don't chase above ₹103\.00/);
  assert.match(message, /https:\/\/t\.me\/TradersAddaByRR/);
  assert.match(message, /https:\/\/traderspro\.trade\//);
  assert.match(message, /Technical research for educational purposes only/);
  assert.match(message, /not buy\/sell recommendations/);

  assert.doesNotMatch(message, /HISTORICAL BACKTEST|Historical Backtest/i);
  assert.doesNotMatch(message, /POSITION SIZING|Reference Quantity|Capital Required|Maximum Planned Risk/i);
  assert.doesNotMatch(message, /TRADERS ADDA VIEW|MARKET STATUS|CMP:|SL:|MA30|Mansfield RS/i);
  assert.doesNotMatch(message, /Based on \d+ historical trades|T1 Hit:|Average Outcome/i);
  assert.ok(message.length < 1000, `expected a short brief, got ${message.length} characters`);
});

test("stale row suppresses the plan and states the freshness limitation", () => {
  const staleScan = {
    ...scan,
    rows: [{ ...row, dataIssue: "Quote is delayed/stale." }],
  };
  const message = buildStockAnalysisTelegramMessage(staleScan, "AAA");
  assert.match(message, /⚪ <b>Status: Avoid<\/b>/);
  assert.match(message, /No reference plan available/);
  assert.match(message, /Data not fresh/);
  assert.match(message, /Quote is delayed\/stale\./);
  assert.doesNotMatch(message, /Quote is delayed\/stale\.\./);
  assert.doesNotMatch(message, /Entry ₹/);
  assert.doesNotMatch(message, /POSITION SIZING|HISTORICAL BACKTEST/i);
  assert.match(message, /https:\/\/t\.me\/TradersAddaByRR/);
  assert.match(message, /https:\/\/traderspro\.trade\//);
});

test("stock Telegram brief refuses symbols without a liquid current scan row", () => {
  assert.throws(() => buildStockAnalysisTelegramMessage(scan, "MISSING"), /No current liquid scan analysis/);
});
