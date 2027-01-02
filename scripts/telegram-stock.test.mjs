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

const DAY = 86_400_000;
const closes = [];
for (let cycle = 0; cycle < 4; cycle += 1) {
  for (let k = 0; k <= 10; k += 1) closes.push(100 + k);
  for (let k = 9; k >= 1; k -= 1) closes.push(100 + k);
}
closes.push(104, 105);
const dailyCandles = closes.map((close, index) => ({
  t: Date.parse("2025-01-06T03:45:00Z") + index * DAY,
  open: close,
  high: close + 0.5,
  low: close - 0.5,
  close,
  volume: 100,
}));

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
const messageFor = (currentScan, symbol = "AAA", picks = pickContext(), dailyHistory = null) =>
  buildStockAnalysisTelegramMessage(currentScan, symbol, picks, dailyHistory);

test("stock Telegram brief mirrors the app Pick as its only buy status", () => {
  const message = messageFor(scan, "aaa");
  assert.match(message, /📊 <b>AAA — TRADERS ADDA PICK #1<\/b>/);
  assert.match(message, /A&amp;B &lt;Industries&gt; · NSE: AAA/);
  assert.match(message, /💰 ₹100\.00 \(\+1\.00%\)/);
  assert.match(message, /Quote source: Delayed market feed/);
  assert.match(message, /Traders Adda Pick #1/);
  assert.match(message, /Buy plan ready: it just broke out/);
  assert.match(message, /Buy ₹100\.00 · Stop ₹88\.00 \(−12\.0%\)/);
  assert.match(message, /T1 ₹116\.00 \(\+16%\) · T2 ₹124\.00 \(\+24%\)/);
  assert.match(message, /Market breadth gate[\s\S]*PASSED · 100% \(requires 35%\)/);
  assert.match(message, /<b>Where in the move<\/b>/);
  assert.match(message, /Pivot: ₹98\.00 \(\+2\.0% vs pivot\)/);
  assert.match(message, /TA Zenith — Base forming/);
  assert.doesNotMatch(message, /Blue sky/);
  assert.match(message, /<b>Chart strength<\/b>/);
  assert.match(message, /Nearby daily support &amp; resistance/);
  assert.match(message, /Daily history unavailable; levels were not calculated/);
  assert.match(message, /RS 90 · PA 82 \(A\)/);
  assert.doesNotMatch(message, /Short term checklist|Status by horizon|reference levels|Risk too wide|Avoid/);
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

test("Telegram uses branded core setup names and makes their lifecycle explicit", () => {
  const message = messageFor({
    ...scan,
    extraRows: [{
      ...row,
      key: "AAA:played-out",
      screens: ["Multi-year breakouts", "IPO base"],
      stage: "played-out",
    }],
  });

  assert.match(message, /TA Zenith — Base forming/);
  assert.match(message, /TA Horizon — Played out/);
  assert.match(message, /IPO base — Played out/);
  assert.match(message, /Screen matches are context only, not separate buy signals/);
  assert.doesNotMatch(message, /Blue sky|Multi-year breakouts/);
});

test("an unlisted stale stock gets no Pick plan or competing horizon verdict", () => {
  const staleScan = {
    ...scan,
    rows: [{ ...row, dataIssue: "Quote is delayed/stale." }],
  };
  const message = messageFor(staleScan, "AAA", pickContext(100, []));
  assert.match(message, /NO TRADERS ADDA PICK TODAY/);
  assert.match(message, /Not in today's app Picks list; no Pick plan is shown/);
  assert.match(message, /Market breadth gate[\s\S]*PASSED · 100% \(requires 35%\)/);
  assert.match(message, /This market filter does not make the stock a Pick/);
  assert.match(message, /Setup phase is context only; it does not change the no-Pick verdict above/);
  assert.doesNotMatch(message, /Short term checklist|Status by horizon|Risk too wide/);
  assert.doesNotMatch(message, /Entry ₹/);
  assert.doesNotMatch(message, /POSITION SIZING|HISTORICAL BACKTEST/i);
  assert.match(message, /https:\/\/t\.me\/TradersAddaByRR/);
  assert.match(message, /https:\/\/traderspro\.trade\//);
});

test("Telegram adds the nearest app-calculated daily S/R zones as context, without creating a Pick plan", () => {
  const message = messageFor(
    { ...scan, rows: [{ ...row, stage: "forming" }] },
    "AAA",
    pickContext(37, []),
    { candles: dailyCandles, source: "Delayed market feed" },
  );

  assert.match(message, /NO TRADERS ADDA PICK TODAY/);
  assert.match(message, /This market filter does not make the stock a Pick/);
  assert.match(message, /Forming base/);
  assert.match(message, /Setup phase is context only/);
  assert.match(message, /Nearby daily support &amp; resistance/);
  assert.match(message, /Daily history: Delayed market feed · 28 March 2025 candle/);
  assert.match(message, /Support zone ₹99\.50–₹99\.50 \(5\.2% below daily close; 3 swing touches\)/);
  assert.match(message, /Resistance zone ₹110\.50–₹110\.50 \(5\.2% above daily close; 4 swing touches\)/);
  assert.match(message, /context only—not entry, stop, or target levels/);
  assert.doesNotMatch(message, /Pick levels:|Stop ₹|T1 ₹|T2 ₹|Buy plan ready/);
});

test("stock Telegram brief refuses symbols without a liquid current scan row", () => {
  assert.throws(() => buildStockAnalysisTelegramMessage(scan, "MISSING"), /No current liquid scan analysis/);
});

test("Telegram shows only the app Pick market gate, not a competing research threshold", () => {
  const message = messageFor(scan, "AAA", pickContext(40));
  assert.match(message, /Market breadth gate[\s\S]*PASSED · 40% \(requires 35%\)/);
  assert.doesNotMatch(message, /short term threshold|50%|Short term checklist/);
});

test("Telegram does not add horizon statuses beside the app Pick decision", () => {
  const marketRows = Array.from({ length: 100 }, (_, index) => ({
    ...row,
    key: `MKT${index}`,
    symbol: `MKT${index}`,
    vs50: index < 37 ? 1 : -1,
  }));
  const message = messageFor({ ...scan, marketRows }, "AAA", pickContext(37));
  assert.match(message, /📊 <b>AAA — TRADERS ADDA PICK #1<\/b>/);
  assert.match(message, /Buy plan ready: it just broke out/);
  assert.match(message, /Market breadth gate[\s\S]*PASSED · 37% \(requires 35%\)/);
  assert.doesNotMatch(message, /Avoid|Short term checklist|Status by horizon|50%/);
});

test("Telegram uses a non-buy app Pick verdict instead of substituting horizon status", () => {
  const waitingPick = {
    ...appPick,
    analysis: { ...appPick.analysis, status: "Wait", headline: "Wait: results are in 2 days." },
  };
  const message = messageFor(scan, "AAA", pickContext(100, [waitingPick]));
  assert.match(message, /TRADERS ADDA PICK #1/);
  assert.match(message, /Wait: results are in 2 days/);
  assert.doesNotMatch(message, /Buy plan ready|Avoid|Short term checklist/);
});

test("RVOL is labeled as context only", () => {
  const message = messageFor({
    ...scan,
    rows: [{ ...row, rvol: { ratio: 0.5, projected: true } }],
  });
  assert.match(message, /Projected RVOL: ~0\.5x \(context only\)/);
});

test("Telegram identifies climbing as lifecycle context, not another verdict", () => {
  const message = messageFor({ ...scan, rows: [{ ...row, stage: "climbing" }] });
  assert.match(message, /Climbing \(active breakout 5\+ sessions\)/);
  assert.match(message, /Lifecycle label only; the Traders Adda Pick status is above/);
  assert.doesNotMatch(message, /Avoid|Short term checklist/);
});

test("Telegram uses the app's Fresh breakout lifecycle wording without a competing status", () => {
  const message = messageFor({ ...scan, rows: [{ ...row, stage: "breakout" }] });
  assert.match(message, /Fresh breakout \(setup phase\)/);
  assert.match(message, /Lifecycle label only; the Traders Adda Pick status is above/);
  assert.doesNotMatch(message, /near pivot\/buy zone/);
  assert.doesNotMatch(message, /Avoid|Short term checklist/);
});

test("Telegram keeps the app Pick as the sole verdict when horizon metrics disagree", () => {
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
  assert.match(message, /Market breadth gate[\s\S]*PASSED · 37% \(requires 35%\)/);
  assert.doesNotMatch(message, /Short term checklist|Avoid|Risk too wide|Status by horizon|50%/);
});
