import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { breakoutChecklist } from "../src/lib/screen/breakoutChecklist.ts";
import { STAGE2_BASE_RULES } from "../src/lib/screen/stage2Bases.ts";
import { READY_RULES } from "../src/lib/screen/readyToRun.ts";
import { SETUP_BREADTH_MIN } from "../src/lib/screen/setupGate.ts";

const DAY = 86400e3;
const bar = (i, close, { high = close + 1, low = close - 1, volume = 2_000_000 } = {}) => ({ t: i * DAY, open: close, high, low, close, volume });
/** 70 quiet sessions followed by one breakout session with controlled volume and close position. */
const candles = ({ volume = 3_000_000, high = 112, low = 108, close = 111 } = {}) => [
  ...Array.from({ length: 70 }, (_, i) => bar(i, 100 + i * 0.1, { volume: 2_000_000 })),
  bar(70, close, { high, low, volume }),
];
const byKey = (r) => Object.fromEntries(r.items.map((x) => [x.key, x]));

test("not enough history returns null rather than guessing", () => {
  assert.equal(breakoutChecklist({ candles: [] }), null);
  assert.equal(breakoutChecklist({ candles: Array.from({ length: 19 }, (_, i) => bar(i, 100)) }), null);
  assert.ok(breakoutChecklist({ candles: candles() }));
});

test("all four checks pass on a strong close with our exact thresholds", () => {
  const r = breakoutChecklist({ candles: candles(), pivotPrice: 105, dry: 0.72, baseDepth: 7.2, breadth50: 42 });
  assert.equal(r.failed, 0);
  assert.equal(r.unavailable, 0);
  assert.equal(byKey(r).pivot.state, "pass");
  assert.equal(byKey(r).volume.state, "pass");
  assert.equal(byKey(r)["close-position"].state, "pass");
  assert.equal(byKey(r)["quiet-base"].state, "pass");
  assert.equal(r.volumeRatio, 1.5);
  assert.equal(r.closeInRange, 0.75);
  assert.match(r.headline, /All four checks line up/);
  assert.match(r.context.join(" "), /7\.2%/);
  assert.match(r.context.join(" "), /did not find an 8% depth cutoff/);
  assert.match(r.context.join(" "), /42%.*35%/);
});

test("each threshold boundary flips its check, using the live constants", () => {
  const vol = STAGE2_BASE_RULES.confirmVolumeRatio;
  const quiet = READY_RULES.dryUpAt;
  assert.equal(byKey(breakoutChecklist({ candles: candles({ volume: 2_000_000 * (vol - 0.01) }), pivotPrice: 105, dry: quiet })).volume.state, "fail");
  assert.equal(byKey(breakoutChecklist({ candles: candles({ volume: 2_000_000 * vol }), pivotPrice: 105, dry: quiet })).volume.state, "pass");
  assert.equal(byKey(breakoutChecklist({ candles: candles(), pivotPrice: 105, dry: quiet + 0.01 }))["quiet-base"].state, "fail");
  assert.equal(byKey(breakoutChecklist({ candles: candles(), pivotPrice: 105, dry: quiet }))["quiet-base"].state, "pass");
  assert.equal(byKey(breakoutChecklist({ candles: candles({ high: 120, low: 100, close: 109.9 }), pivotPrice: 105, dry: quiet }))["close-position"].state, "fail");
  assert.equal(byKey(breakoutChecklist({ candles: candles({ high: 120, low: 100, close: 110 }), pivotPrice: 105, dry: quiet }))["close-position"].state, "pass");
  assert.equal(byKey(breakoutChecklist({ candles: candles(), pivotPrice: 110, dry: quiet })).pivot.state, "pass");
  assert.equal(byKey(breakoutChecklist({ candles: candles(), pivotPrice: 112, dry: quiet })).pivot.state, "fail");
});

test("missing measurements are na, never a pass, and lower the headline", () => {
  const r = breakoutChecklist({ candles: candles({ high: 110, low: 110, close: 110, volume: 2_000_000 }) });
  assert.equal(r.unavailable, 3);
  assert.equal(r.failed, 1); // 1.0× average volume fails the 1.5× check
  assert.equal(byKey(r).pivot.state, "na");
  assert.equal(byKey(r)["close-position"].state, "na");
  assert.equal(byKey(r)["quiet-base"].state, "na");
  assert.equal(byKey(r).volume.state, "fail");
  assert.match(r.headline, /Only 1 of 4 checks/);
  const weakMarket = breakoutChecklist({ candles: candles({ volume: 2_000_000 }), pivotPrice: 105, dry: null, breadth50: SETUP_BREADTH_MIN - 5 });
  assert.equal(weakMarket.failed, 1, "breadth is context, not a pass/fail check");
  assert.match(weakMarket.context.join(" "), /under our 35% market check/);
});

test("the wording stays descriptive, research-only and cites our own backtest", () => {
  const component = readFileSync(new URL("../src/components/BreakoutChecklist.tsx", import.meta.url), "utf8");
  const lib = readFileSync(new URL("../src/lib/screen/breakoutChecklist.ts", import.meta.url), "utf8");
  const text = `${component} ${lib}`;
  assert.doesNotMatch(text, /buy now|recommended stock|guaranteed profit|will rise/i);
  assert.match(component, /not a buy signal or a forecast/);
  assert.match(component, /breakeven after costs/);
  assert.match(lib, /STAGE2_BASE_RULES\.confirmVolumeRatio/);
  assert.match(lib, /READY_RULES\.dryUpAt/);
  assert.match(lib, /SETUP_BREADTH_MIN/);
});
