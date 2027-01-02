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

const appPick = {
  symbol: "AAA",
  tag: "broke",
  buy: 100,
  stop: 88,
  analysis: {
    status: "Buy now",
    headline: "Buy plan ready: it just broke out. Buy near ₹100.00, stop ₹88.00.",
    plan: {
      stopPercent: 12,
      targets: { t1: 116, t1Percent: 16, t2: 124, t2Percent: 24 },
    },
  },
};

const pickContext = (breadth50 = 100, picks = [appPick]) => ({ breadth50, picks });
const messageFor = (currentScan, symbol = "AAA", picks = pickContext()) =>
  buildStockAnalysisTelegramMessage(currentScan, symbol, picks);

test("stock Telegram brief mirrors the app Pick and separately labels horizon research", () => {
  const message = messageFor(scan, "aaa");
  assert.match(message, /📊 <b>AAA — TRADERS ADDA PICK #1<\/b>/);
  assert.match(message, /A&amp;B &lt;Industries&gt; \| NSE: AAA/);
  assert.match(message, /Price ₹100\.00 \(\+1\.00%\)/);
  assert.match(message, /Quote source: Delayed market feed/);
  assert.match(message, /Buy plan ready: it just broke out/);
  assert.match(message, /App plan: Stop −12\.0% · T1 ₹116\.00 \(\+16%\) · T2 ₹124\.00 \(\+24%\)/);
  assert.match(message, /🟢 <b>Short term checklist: Buy ready<\/b>/);
  assert.match(message, /☑️ 9 of 9 checklist checks pass\./);
  assert.match(message, /App setup gate: PASSED \(100%; needs 35%\)/);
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

  assert.doesNotMatch(message, /NOT BUY-READY/);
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
  const message = messageFor(staleScan, "AAA", pickContext(100, []));
  assert.match(message, /NOT LISTED IN TRADERS ADDA PICKS/);
  assert.match(message, /⚪ <b>Short term checklist: Avoid<\/b>/);
  assert.match(message, /No short-term reference plan available/);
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

test("Telegram separates the app's 35% Pick gate from short-term research checks", () => {
  const rows = [
    { ...row, oscillatorScore: { ...row.oscillatorScore, score: 8 } },
    ...[false, false, false, true].map((above, index) => ({
      ...row,
      key: `BBB${index}`,
      symbol: `BBB${index}`,
      vs50: above ? 1 : -1,
    })),
  ];
  const message = messageFor({ ...scan, rows }, "AAA", pickContext(40));
  assert.match(message, /Short term checklist: Avoid/);
  assert.match(message, /Market breadth: 40% \(below the short term threshold of 50%\)/);
  assert.match(message, /App setup gate: PASSED \(40%; needs 35%\)/);
});

test("app Pick verdict and short-term Watch status remain explicitly separate", () => {
  const marketRows = Array.from({ length: 100 }, (_, index) => ({
    ...row,
    key: `MKT${index}`,
    symbol: `MKT${index}`,
    vs50: index < 37 ? 1 : -1,
  }));
  const message = messageFor({ ...scan, marketRows }, "AAA", pickContext(37));
  assert.match(message, /📊 <b>AAA — TRADERS ADDA PICK #1<\/b>/);
  assert.match(message, /Short term checklist: Watch/);
  assert.match(message, /Every stock check passes; wait for market breadth to recover\./);
  assert.match(message, /Market breadth: 37% \(below the short term threshold of 50%\)/);
  assert.match(message, /Failed checklist: Market breadth\./);
  assert.match(message, /App setup gate: PASSED \(37%; needs 35%\)/);
  assert.doesNotMatch(message, /NOT BUY-READY/);
});

test("Watch status explains a blocking risk warning instead of implying breadth failed", () => {
  const message = messageFor({
    ...scan,
    rows: [{
      ...row,
      riskFlags: [{ key: "gap-fade", label: "Gap-up faded", severity: "high", detail: "The opening gap faded." }],
    }],
  });
  assert.match(message, /📊 <b>AAA — TRADERS ADDA PICK #1<\/b>/);
  assert.match(message, /Short term checklist: Watch/);
  assert.match(message, /Every check passes, but wait: gap-up faded\./);
  assert.match(message, /Market breadth: 100% \(meets the short term threshold of 50%\)/);
  assert.doesNotMatch(message, /Failed checklist:/);
});

test("status headline adapts for extended and stale data", () => {
  const extended = messageFor({
    ...scan,
    rows: [{ ...row, price: 105 }],
  }, "AAA", pickContext(100, []));
  assert.match(extended, /📊 <b>AAA — NOT LISTED IN TRADERS ADDA PICKS<\/b>/);
  assert.match(extended, /Short term checklist: Extended/);

  const stale = messageFor({
    ...scan,
    rows: [{ ...row, dataIssue: "Quote is delayed/stale." }],
  }, "AAA", pickContext(100, []));
  assert.match(stale, /📊 <b>AAA — NOT LISTED IN TRADERS ADDA PICKS<\/b>/);
  assert.match(stale, /Short term checklist: Avoid/);
});

test("RVOL is labeled as context, not an extra checklist condition", () => {
  const message = messageFor({
    ...scan,
    rows: [{ ...row, rvol: { ratio: 0.5, projected: true } }],
  });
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
  const message = messageFor({ ...scan, rows: [row], marketRows }, "AAA", pickContext(20));
  assert.match(message, /Market breadth: 20% \(below the short term threshold of 50%\)/);
  assert.match(message, /App setup gate: NOT PASSED \(20%; needs 35%\)/);
});

test("Telegram explains climbing as an active, older breakout rather than a buy signal", () => {
  const message = messageFor({ ...scan, rows: [{ ...row, stage: "climbing" }] });
  assert.match(message, /Climbing \(active breakout 5\+ sessions\)/);
  assert.match(message, /remained active for 5\+ sessions under completed-close exit rules/);
  assert.match(message, /not a buy-zone or buy-ready signal/);
});

test("Telegram uses the app's Fresh breakout lifecycle wording without calling it a buy", () => {
  const message = messageFor({ ...scan, rows: [{ ...row, stage: "breakout" }] });
  assert.match(message, /Fresh breakout \(setup phase\)/);
  assert.match(message, /not today's price move or a buy signal/);
  assert.doesNotMatch(message, /near pivot\/buy zone/);
});

test("Telegram mirrors an app buy pick even when its short-term checklist says Avoid", () => {
  const avoidRow = {
    ...row,
    oscillatorScore: { ...row.oscillatorScore, score: 9.7, levels: { ...row.oscillatorScore.levels, riskPercent: 7.2 } },
  };
  const marketRows = Array.from({ length: 100 }, (_, index) => ({
    ...row,
    key: `MKT${index}`,
    symbol: `MKT${index}`,
    vs50: index < 37 ? 1 : -1,
  }));
  const message = messageFor(
    { ...scan, rows: [avoidRow], marketRows },
    "AAA",
    pickContext(37),
  );

  assert.match(message, /TRADERS ADDA PICK #1/);
  assert.match(message, /Buy plan ready: it just broke out/);
  assert.match(message, /Short term checklist: Avoid/);
  assert.match(message, /Failed checklist: Market breadth, Oscillator score at least 10, Risk at most 6%/);
  assert.match(message, /App setup gate: PASSED \(37%; needs 35%\)/);
  assert.doesNotMatch(message, /NOT BUY-READY/);
});
