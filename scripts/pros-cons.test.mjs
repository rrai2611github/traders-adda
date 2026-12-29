import test from "node:test";
import assert from "node:assert/strict";
import { prosAndCons, prosConsChanges, pnCounts, verdictFor, MIN_SESSIONS, GROUPS, GRADE_TEXT } from "../src/lib/screen/prosCons.ts";

const DAY = 86400e3;
const bar = (i, close, { high = close + 1, low = close - 1, volume = 2_000_000 } = {}) => ({ t: i * DAY, open: close, high, low, close, volume });
/** A steady climb of `n` sessions from `start` by `step` a day. */
const climb = (n, start = 100, step = 0.5, vol) => Array.from({ length: n }, (_, i) => bar(i, start + i * step, vol ? { volume: vol(i) } : {}));
const byId = (r) => Object.fromEntries([...r.positives, ...r.negatives, ...r.neutral].map((x) => [x.id, x]));

test("too little history gives nothing, rather than guessing", () => {
  assert.equal(prosAndCons({ candles: climb(MIN_SESSIONS - 1) }), null);
  assert.ok(prosAndCons({ candles: climb(MIN_SESSIONS) }));
});

test("a steady uptrend near its high is mostly positive, with Stage 2 and the averages graded well", () => {
  const r = prosAndCons({ candles: climb(300), rs: 92 });
  const m = byId(r);
  assert.equal(m.stage2.grade, 2);
  assert.equal(m.stack.grade, 2);
  assert.equal(m.rs.grade, 2);
  assert.equal(m.fromHigh.grade, 2);
  assert.ok(r.tilt >= 12, `tilt ${r.tilt}`);
  assert.ok(r.positives.length > r.negatives.length);
  assert.ok(r.positives.every((x) => x.grade > 0) && r.negatives.every((x) => x.grade < 0));
});

test("a steady downtrend is mostly negative", () => {
  const r = prosAndCons({ candles: climb(300, 300, -0.6), rs: 12 });
  const m = byId(r);
  assert.equal(m.stage2.grade, -2);
  assert.equal(m.above200.grade, -2);
  assert.equal(m.rs.grade, -2);
  assert.ok(r.tilt <= -12, `tilt ${r.tilt}`);
  assert.ok(r.negatives.length > r.positives.length);
});

test("the tilt is the graded weight of positives against negatives, and the verdict follows it", () => {
  const r = prosAndCons({ candles: climb(300), rs: 90 });
  const pos = r.positives.reduce((s, x) => s + x.grade, 0), neg = r.negatives.reduce((s, x) => s + Math.abs(x.grade), 0);
  assert.equal(r.tilt, Math.round(((pos - neg) / (pos + neg)) * 100));
  assert.equal(r.verdict, verdictFor(r.tilt));
  assert.equal(verdictFor(40), "The positives clearly outweigh the negatives");
  assert.equal(verdictFor(20), "Leans positive, with some real negatives");
  assert.equal(verdictFor(0), "Positives and negatives roughly balance");
  assert.equal(verdictFor(-20), "Leans negative");
  assert.equal(verdictFor(-50), "The negatives clearly outweigh the positives");
});

test("rules that need a long history are left out, not graded, when there is not enough", () => {
  const m = byId(prosAndCons({ candles: climb(100) }));
  assert.equal(m.above200, undefined);
  assert.equal(m.stage2, undefined);
  assert.equal(m.ret252, undefined);
  assert.ok(m.above50 && m.ret63);
  assert.equal(m.rs, undefined, "no RS rating is given, so none is graded");
});

test("volume on the last day is read against its direction", () => {
  const base = climb(300);
  const upBig = [...base.slice(0, 299), bar(299, base[298].close + 3, { volume: 9_000_000 })];
  const downBig = [...base.slice(0, 299), bar(299, base[298].close - 3, { volume: 9_000_000 })];
  assert.equal(byId(prosAndCons({ candles: upBig })).volume.grade, 2);
  assert.equal(byId(prosAndCons({ candles: downBig })).volume.grade, -2);
});

test("a thin stock is flagged on traded value; a heavy one is not", () => {
  const thin = climb(300, 100, 0.5, () => 2_000); // about 0.3 crore a day
  assert.equal(byId(prosAndCons({ candles: thin })).liquidity.grade, -2);
  assert.ok(byId(prosAndCons({ candles: climb(300, 100, 0.5, () => 5_000_000) })).liquidity.grade >= 1);
});

test("a stock far above its 50-day average is graded as stretched", () => {
  const c = climb(300, 100, 0.2);
  const run = [...c.slice(0, 280), ...Array.from({ length: 20 }, (_, k) => bar(280 + k, c[279].close * (1 + 0.025 * (k + 1))))];
  assert.ok(byId(prosAndCons({ candles: run })).extension.grade <= -1);
});

test("every item has a group, a value and a comment, and groups come from the fixed list", () => {
  const r = prosAndCons({ candles: climb(300), rs: 60 });
  for (const x of [...r.positives, ...r.negatives, ...r.neutral]) {
    assert.ok(GROUPS.includes(x.group), x.id);
    assert.ok(x.value && x.comment && x.name, x.id);
  }
  assert.equal(new Set([...r.positives, ...r.negatives, ...r.neutral].map((x) => x.id)).size, r.positives.length + r.negatives.length + r.neutral.length, "no rule is listed twice");
});

test("the nightly diff lists the named rule grades that gained or lost, with both tilts", () => {
  const base = climb(300, 100, 0.3);
  // A sharp drop on the last session knocks several trend and risk rules down a grade.
  const drop = [...base.slice(0, 299), bar(299, base[298].close * 0.88, { volume: 9_000_000 })];
  const changes = prosConsChanges({ candles: drop });
  assert.ok(changes);
  assert.equal(changes.sessions, 300);
  assert.equal(changes.tiltBefore, prosAndCons({ candles: base }).tilt);
  assert.equal(changes.tilt, prosAndCons({ candles: drop }).tilt);
  assert.ok(changes.lost.length > 0, "the sharp down day costs grades");
  for (const item of [...changes.gained, ...changes.lost]) {
    assert.ok(item.name && GROUPS.includes(item.group), item.id);
    assert.ok(item.from !== item.to && GRADE_TEXT[item.from] && GRADE_TEXT[item.to]);
    assert.equal(item.direction, item.to > item.from ? "gained" : "lost");
  }
  assert.equal(changes.gained.some((x) => x.id === "rs"), false, "RS is skipped when yesterday's RS is unknown");
});

test("the nightly diff is null without two comparable closes, and skips RS unless yesterday's RS is given", () => {
  assert.equal(prosConsChanges({ candles: climb(MIN_SESSIONS) }), null);
  assert.ok(prosConsChanges({ candles: climb(MIN_SESSIONS + 1) }));
  const r = prosConsChanges({ candles: climb(300), rs: 92, rsBefore: 40 });
  assert.ok(r.gained.some((x) => x.id === "rs" && x.from === -1 && x.to === 2));
});

test("pnCounts is the same answer as the full result, reduced to counts for a list row", () => {
  const candles = climb(300);
  const full = prosAndCons({ candles, rs: 90 });
  assert.deepEqual(pnCounts({ candles, rs: 90 }), { p: full.positives.length, n: full.negatives.length, tilt: full.tilt });
  assert.equal(pnCounts({ candles: climb(MIN_SESSIONS - 1) }), null);
});
