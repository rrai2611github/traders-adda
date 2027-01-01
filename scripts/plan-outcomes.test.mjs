import test from "node:test";
import assert from "node:assert/strict";
import { expectedLastCompletedSessionDate, reviewPlanOutcomes } from "../src/lib/plans/outcomes.ts";
import { parseNewPlan } from "../src/lib/plans/plans.ts";

const savedDate = "2026-10-05";
const savedAt = Date.parse(`${savedDate}T10:00:00+05:30`);

function makePlan() {
  const parsed = parseNewPlan({
    symbol: "ITC",
    triggerPrice: 100,
    stopPrice: 90,
    target1Price: 120,
    target2Price: 130,
    analysisSnapshot: {
      version: 1,
      asOf: savedAt,
      sessionDateKey: savedDate,
      dataSourceId: "yahoo",
      provisional: false,
      inputs: { close: 100, atr: 2, swingLow: 95, ema21: 99, ema50: 98, sma50: 97, sma100: 95, high52: 125 },
      marketBreadthPercent: 60,
      benchmarkPrice: 100,
      sizing: { capital: 100000, riskPercent: 1, quantity: 10, invested: 1000, maxLoss: 100 },
    },
  });
  return {
    ...parsed,
    id: 1,
    name: "ITC",
    status: "watching",
    quantity: 10,
    riskAmount: 100,
    statusNote: "",
    statusPrice: null,
    statusAt: null,
    lastEvaluatedAt: null,
    lastEvaluatedPrice: null,
    createdAt: savedAt,
    updatedAt: savedAt,
  };
}

function makeSnapshot(futureSessions) {
  const history = [{
    t: savedAt,
    open: 100,
    high: 101,
    low: 99,
    close: 100,
    volume: 1000,
  }];
  let dayNumber = Date.parse(`${savedDate}T00:00:00.000Z`);
  for (let index = 0; index < futureSessions; index += 1) {
    do {
      dayNumber += 86_400_000;
    } while ([0, 6].includes(new Date(dayNumber).getUTCDay()));
    const day = new Date(dayNumber);
    const t = Date.parse(`${day.toISOString().slice(0, 10)}T10:00:00+05:30`);
    history.push({
      t,
      open: 100,
      high: index === 4 ? 121 : index >= 19 ? 131 : 105,
      low: index === 4 ? 89 : 95,
      close: index === 4 ? 110 : index === 19 ? 120 : index === 59 ? 130 : 100,
      volume: 1000,
    });
  }
  const benchmark = history.map((candle, index) => ({ ...candle, close: index === 0 ? 100 : index === 5 ? 105 : index === 20 ? 110 : index === 60 ? 120 : 100 }));
  return {
    id: 1,
    providerId: "yahoo",
    startedAt: savedAt,
    completedAt: savedAt,
    sessionDateKey: savedDate,
    total: 1,
    quotes: new Map(),
    histories: new Map([["ITC", history]]),
    turnoverCr: new Map(),
    unavailable: [],
    benchmark,
    dataQuality: {},
  };
}

test("plan reviews compare completed stock and benchmark closes at 5, 20 and 60 sessions", () => {
  const review = reviewPlanOutcomes(makePlan(), makeSnapshot(60), "2027-05-01", false);
  assert.equal(review.milestones[0].stockReturnPercent, 10);
  assert.equal(review.milestones[0].benchmarkReturnPercent, 5);
  assert.equal(review.milestones[0].relativeReturnPercent, 5);
  assert.equal(review.milestones[0].levelTouches.ambiguousSameSession, true);
  assert.equal(review.milestones[1].stockReturnPercent, 20);
  assert.equal(review.milestones[2].stockReturnPercent, 30);
  assert.equal(review.milestones[2].state, "ready");
});

test("plan reviews keep incomplete milestones pending and refuse simulated history", () => {
  const pending = reviewPlanOutcomes(makePlan(), makeSnapshot(2), "2027-02-01", false);
  assert.equal(pending.milestones[0].state, "pending");
  assert.equal(pending.milestones[0].observedSessions, 2);

  const simulated = { ...makeSnapshot(60), providerId: "mock" };
  const unavailable = reviewPlanOutcomes(makePlan(), simulated, "2027-05-01", false);
  assert.equal(unavailable.milestones[0].state, "unavailable");
});

test("monitoring only treats a live session as complete after its close", () => {
  assert.equal(expectedLastCompletedSessionDate(Date.parse("2027-01-05T10:00:00+05:30")), "2027-01-04");
  assert.equal(expectedLastCompletedSessionDate(Date.parse("2027-01-05T16:00:00+05:30")), "2027-01-05");
});
