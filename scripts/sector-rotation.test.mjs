import test from "node:test";
import assert from "node:assert/strict";
import { buildSectorRotation } from "../src/lib/screen/sectorRotation.ts";

const candle = (index, close) => ({
  t: Date.UTC(2026, 0, index + 1, 12),
  open: close,
  high: close,
  low: close,
  close,
  volume: 1_000,
});
const series = (length, closeAt) => Array.from({ length }, (_, index) => candle(index, closeAt(index)));
const equity = (symbol, sector, extra = {}) => ({
  symbol,
  sector,
  series: "EQ",
  marketCapCr: 500,
  ...extra,
});

function build({ benchmark, histories, equities, isLive = false, sessionDateKey }) {
  const lastBenchmark = benchmark?.at(-1)?.t;
  const lastHistory = histories.values().next().value?.at(-1)?.t;
  return buildSectorRotation({
    equities,
    histories,
    turnoverCr: new Map(equities.map((stock) => [stock.symbol, 10])),
    benchmark,
    sessionDateKey: sessionDateKey ?? new Date(lastBenchmark ?? lastHistory ?? 0).toISOString().slice(0, 10),
    currentSessionIsLive: isLive,
  });
}

test("ranks sectors by median excess return and measures participation breadth", () => {
  const benchmark = series(210, () => 100);
  const equities = [
    equity("A1", "Alpha"), equity("A2", "Alpha"), equity("A3", "Alpha"),
    equity("B1", "Beta"), equity("B2", "Beta"), equity("B3", "Beta"),
  ];
  const histories = new Map([
    ["A1", series(210, (index) => 100 + index)],
    ["A2", series(210, (index) => 100 + index * 0.8)],
    ["A3", series(210, (index) => 100 + index * 0.6)],
    ["B1", series(210, () => 100)],
    ["B2", series(210, () => 100)],
    ["B3", series(210, () => 100)],
  ]);
  const result = build({ benchmark, histories, equities });
  assert.equal(result.asOf, "2026-07-29");
  assert.equal(result.sectors[0].sector, "Alpha");
  assert.ok(result.sectors[0].returns["1m"].excessPercent > result.sectors[1].returns["1m"].excessPercent);
  assert.equal(result.sectors[1].breadth["20"].percent, 100);
  assert.equal(result.sectors[1].breadth["20"].covered, 3);
  assert.equal(result.sectors[1].returns["1w"].covered, 3);
});

test("weekly momentum compares equal five-session windows using the same constituents", () => {
  const benchmark = series(20, () => 100);
  const equities = [equity("A1", "Alpha"), equity("A2", "Alpha"), equity("A3", "Alpha")];
  const histories = new Map(equities.map((stock) => [
    stock.symbol,
    series(20, (index) => index < 14 ? 100 : 100 + (index - 13) * 2),
  ]));
  const result = build({ benchmark, histories, equities, sessionDateKey: "2026-01-20" });
  const trend = result.sectors[0].weeklyMomentum;
  assert.equal(trend.covered, 3);
  assert.equal(trend.trend, "improving");
  assert.ok(trend.changePp > 0);
});

test("does not count the forming session in returns or moving-average breadth", () => {
  const benchmark = series(210, () => 100);
  const equities = [equity("A1", "Alpha"), equity("A2", "Alpha"), equity("A3", "Alpha")];
  const histories = new Map(equities.map((stock) => [
    stock.symbol,
    [...series(210, () => 100), candle(210, 1_000)],
  ]));
  const result = build({ benchmark: [...benchmark, candle(210, 1_000)], histories, equities, isLive: true });
  assert.equal(result.asOf, "2026-07-29");
  assert.equal(result.sectors[0].breadth["20"].percent, 100);
});

test("withholds relative returns when the benchmark is missing and excludes ineligible stocks", () => {
  const benchmark = series(70, () => 100);
  const eligible = [equity("A1", "Alpha"), equity("A2", "Alpha"), equity("A3", "Alpha")];
  const equities = [
    ...eligible,
    equity("BE1", "Alpha", { series: "BE" }),
    equity("SMALL", "Alpha", { marketCapCr: 100 }),
  ];
  const histories = new Map(eligible.map((stock) => [stock.symbol, series(70, () => 110)]));
  const withoutBenchmark = build({ benchmark: null, histories, equities });
  assert.equal(withoutBenchmark.sectors[0].returns["1w"].excessPercent, null);
  assert.equal(withoutBenchmark.sectors[0].members, 3);
  assert.equal(withoutBenchmark.sectors[0].returns["1w"].covered, 0);

  const withoutCoverage = build({
    benchmark,
    histories: new Map([["A1", series(70, () => 110)]]),
    equities: eligible,
  });
  assert.equal(withoutCoverage.sectors[0].returns["1w"].excessPercent, null);
  assert.equal(withoutCoverage.sectors[0].returns["1w"].covered, 1);
});
