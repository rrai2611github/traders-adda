import test from "node:test";
import assert from "node:assert/strict";
import { buildSwingStageMessage, evaluateSwingStageChanges } from "../src/lib/alerts/swingStageAlert.ts";

const makeRow = (overrides = {}) => ({
  symbol: "AAA",
  name: "Example <Industries>",
  stage: 1,
  stageName: "Basing",
  weeksInStage: 9,
  close: 430.85,
  changePercent: 5.81,
  ma30: 410,
  maSlopePct: 0.4,
  priceVsMaPct: 5.1,
  rsMansfield: 2.5,
  volumeRatio: 2.4,
  pivot: 427.55,
  pivotDistPct: 0.8,
  nearPivot: false,
  extended: false,
  breakoutVolume: false,
  baseWeeks: 9,
  note: "",
  ...overrides,
});

const payload = (rows) => ({
  updatedAt: Date.parse("2026-12-30T10:00:00Z"),
  sessionDateKey: "2026-12-30",
  source: { id: "cache", label: "Cached history", isRealtime: false },
  benchmark: "NIFTY 50",
  scanned: rows.length,
  rows,
  unavailable: [],
});

test("swing stage Telegram message is plain, UTF-8, rupee-denominated and research-only", () => {
  const row = makeRow({ stage: 2, stageName: "Advancing", nearPivot: true, breakoutVolume: true });
  const { events } = evaluateSwingStageChanges(payload([row]), {
    AAA: { stage: 1, nearPivot: false, breakoutVolume: false, pivot: 427.55, sessionDateKey: "2026-12-29" },
  });
  assert.equal(events.length, 1);
  assert.match(events[0].reason, /Entered Stage 2/);

  const message = buildSwingStageMessage(events, payload([row]));
  assert.match(message, /🔔 <b>Traders Adda – Swing Stage Alert<\/b>/);
  assert.match(message, /AAA/);
  assert.match(message, /Example &lt;Industries&gt;/);
  assert.match(message, /Price ₹430\.85 \(\+5\.81%\)/);
  assert.match(message, /30-week average ₹410\.00/);
  assert.match(message, /Pivot ₹427\.55/);
  assert.match(message, /📌 Entered Stage 2/);
  assert.match(message, /Weekly volume 2\.4x/);
  assert.match(message, /https:\/\/t\.me\/TradersAddaByRR/);
  assert.match(message, /https:\/\/traderspro\.trade\//);
  assert.match(message, /not investment advice/);
  assert.doesNotMatch(message, /MA30|Mansfield RS|30W MA|Vol /);
});
