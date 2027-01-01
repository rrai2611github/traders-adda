import test from "node:test";
import assert from "node:assert/strict";
import { evaluatePlan, parseNewPlan, rowToPlan } from "../src/lib/plans/plans.ts";

const validPlan = {
  symbol: "NSE:ITC",
  horizon: "positional",
  triggerPrice: 100,
  stopPrice: 90,
  target1Price: 120,
  target2Price: 130,
};

test("plan parser normalizes stock identifiers and validates directional levels", () => {
  const plan = parseNewPlan(validPlan);
  assert.equal(plan.symbol, "ITC");
  assert.equal(plan.horizon, "positional");
  assert.equal(plan.triggerPrice, 100);

  for (const invalid of [
    { ...validPlan, stopPrice: 100 },
    { ...validPlan, target1Price: 100 },
    { ...validPlan, target2Price: 119 },
    { ...validPlan, horizon: "intraday" },
  ]) {
    assert.throws(() => parseNewPlan(invalid));
  }
});

test("plan analysis snapshots validate and retain their original capture time", () => {
  const captured = parseNewPlan({
    ...validPlan,
    analysisSnapshot: {
      version: 1,
      asOf: Date.parse("2026-12-12T10:00:00Z"),
      sessionDateKey: "2026-12-12",
      dataSourceId: "yahoo",
      provisional: false,
      inputs: { close: 100, atr: 2, swingLow: 95, ema21: 99, ema50: 98, sma50: 97, sma100: 95, high52: 125 },
      marketBreadthPercent: 55,
      benchmarkPrice: 26000,
      sizing: { capital: 100000, riskPercent: 1, quantity: 10, invested: 1000, maxLoss: 100 },
    },
  });
  const snapshot = captured.analysisSnapshot;
  const plan = rowToPlan({
    id: 1,
    symbol: captured.symbol,
    status: "watching",
    horizon: captured.horizon,
    plan_payload: JSON.stringify({ analysisSnapshot: snapshot }),
  });
  assert.equal(plan.analysisSnapshot.capturedAt, snapshot.capturedAt);
  assert.equal(plan.analysisSnapshot.inputs.close, 100);
  assert.throws(() => parseNewPlan({
    ...validPlan,
    analysisSnapshot: { ...snapshot, marketBreadthPercent: 101 },
  }));
});

test("plan evaluation advances watching plans at trigger and prioritizes stop risk", () => {
  const plan = {
    ...parseNewPlan(validPlan),
    id: 1,
    name: "ITC",
    status: "watching",
    quantity: null,
    riskAmount: null,
    note: "",
    source: "test",
    statusNote: "",
    statusPrice: null,
    statusAt: null,
    lastEvaluatedAt: null,
    lastEvaluatedPrice: null,
    createdAt: 1,
    updatedAt: 1,
  };
  assert.equal(evaluatePlan(plan, 100, 10)?.status, "triggered");
  assert.equal(evaluatePlan(plan, 89, 10)?.status, "stopped");
  assert.equal(evaluatePlan({ ...plan, status: "hit_t1" }, 110, 10), null);
});
