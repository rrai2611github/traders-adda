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
  assert.match(message, /📊 <b>AAA — SHORT-TERM BUY READY<\/b>/);
  assert.match(message, /A&amp;B &lt;Industries&gt; \| NSE: AAA/);
  assert.match(message, /Price ₹100\.00 \(\+1\.00%\)/);
  assert.match(message, /Delayed Feed/);
  assert.match(message, /🟢 <b>Short term checklist: Buy ready<\/b>/);
  assert.match(message, /☑️ 9 of 9 checklist checks pass\./);
  assert.match(message, /Primary plan gate: OPEN \(100%; needs 35%\)/);
  assert.match(message, /<b>Where in the move<\/b>/);
  assert.match(message, /Pivot ₹98\.00 \(\+2\.0% vs pivot\)/);
  assert.match(message, /<b>Chart strength<\/b>/);
  assert.match(message, /RS 90 · PA 82 \(A\)/);
  assert.match(message, /<b>Status by horizon<\/b>/);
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
  assert.ok(message.length < 1600, `expected a concise Telegram brief, got ${message.length} characters`);
});

test("stale row suppresses the plan and states the freshness limitation", () => {
  const staleScan = {
    ...scan,
    rows: [{ ...row, dataIssue: "Quote is delayed/stale." }],
  };
  const message = buildStockAnalysisTelegramMessage(staleScan, "AAA");
  assert.match(message, /⚪ <b>Short term checklist: Avoid<\/b>/);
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

test("Telegram separates the 35% primary-plan gate from short-term research checks", () => {
  const rows = [
    { ...row, oscillatorScore: { ...row.oscillatorScore, score: 8 } },
    ...[false, false, false, true].map((above, index) => ({
      ...row,
      key: `BBB${index}`,
      symbol: `BBB${index}`,
      vs50: above ? 1 : -1,
    })),
  ];
  const message = buildStockAnalysisTelegramMessage({ ...scan, rows }, "AAA");
  assert.match(message, /Short term checklist: Avoid/);
  assert.match(message, /Market breadth: 40% \(below the short term threshold of 50%\)/);
  assert.match(message, /Primary plan gate: OPEN \(40%; needs 35%\)\. Separate market filter; it does not override the short term checklist or make a stock Buy ready\./);
});

test("Watch headline states the horizon is not Buy ready when only its breadth check fails", () => {
  const marketRows = Array.from({ length: 100 }, (_, index) => ({
    ...row,
    key: `MKT${index}`,
    symbol: `MKT${index}`,
    vs50: index < 37 ? 1 : -1,
  }));
  const message = buildStockAnalysisTelegramMessage({ ...scan, marketRows }, "AAA");
  assert.match(message, /📊 <b>AAA — SHORT-TERM WATCH · NOT BUY-READY<\/b>/);
  assert.match(message, /Every stock check passes; wait for market breadth to recover\./);
  assert.match(message, /Market breadth: 37% \(below the short term threshold of 50%\)/);
  assert.match(message, /Failed checklist: Market breadth\./);
  assert.match(message, /Primary plan gate: OPEN \(37%; needs 35%\)/);
});

test("Watch status explains a blocking risk warning instead of implying breadth failed", () => {
  const message = buildStockAnalysisTelegramMessage({
    ...scan,
    rows: [{
      ...row,
      riskFlags: [{ key: "gap-fade", label: "Gap-up faded", severity: "high", detail: "The opening gap faded." }],
    }],
  }, "AAA");
  assert.match(message, /📊 <b>AAA — SHORT-TERM WATCH · NOT BUY-READY<\/b>/);
  assert.match(message, /Every check passes, but wait: gap-up faded\./);
  assert.match(message, /Market breadth: 100% \(meets the short term threshold of 50%\)/);
  assert.doesNotMatch(message, /Failed checklist:/);
});

test("status headline adapts for extended and stale data", () => {
  const extended = buildStockAnalysisTelegramMessage({
    ...scan,
    rows: [{ ...row, price: 105 }],
  }, "AAA");
  assert.match(extended, /📊 <b>AAA — SHORT-TERM EXTENDED · NOT BUY-READY<\/b>/);

  const stale = buildStockAnalysisTelegramMessage({
    ...scan,
    rows: [{ ...row, dataIssue: "Quote is delayed/stale." }],
  }, "AAA");
  assert.match(stale, /📊 <b>AAA — SHORT-TERM AVOID · NOT BUY-READY<\/b>/);
});

test("RVOL is labeled as context, not an extra checklist condition", () => {
  const message = buildStockAnalysisTelegramMessage({
    ...scan,
    rows: [{ ...row, rvol: { ratio: 0.5, projected: true } }],
  }, "AAA");
  assert.match(message, /Projected RVOL ~0\.5x \(context only; not a checklist failure\)/);
});

test("Telegram breadth uses unfiltered liquid-market rows rather than the selected universe", () => {
  const marketRows = [
    row,
    ...[false, false, false, false].map((above, index) => ({
      ...row,
      key: `CCC${index}`,
      symbol: `CCC${index}`,
      vs50: above ? 1 : -1,
    })),
    { ...row, key: "THIN", symbol: "THIN", liquid: false, vs50: 1 },
  ];
  const message = buildStockAnalysisTelegramMessage({ ...scan, rows: [row], marketRows }, "AAA");
  assert.match(message, /Market breadth: 20% \(below the short term threshold of 50%\)/);
  assert.match(message, /Primary plan gate: BLOCKED \(20%; needs 35%\)/);
});

test("Telegram explains climbing as an active, older breakout rather than a buy signal", () => {
  const message = buildStockAnalysisTelegramMessage({ ...scan, rows: [{ ...row, stage: "climbing" }] }, "AAA");
  assert.match(message, /Climbing \(active breakout 5\+ sessions\)/);
  assert.match(message, /Active breakout held 5\+ sessions without exit/);
  assert.match(message, /not a buy signal or buy-zone status/);
});
