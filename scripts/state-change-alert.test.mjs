import test from "node:test";
import assert from "node:assert/strict";
import { buildStateChangeMessage, evaluateStateChanges } from "../src/lib/alerts/stateChangeAlert.ts";

const plan = {
  entry: 100,
  buyZoneHigh: 103,
  stop: 95,
  target1: 110,
  target2: 120,
  riskPercent: 5,
  highWinTarget: 105,
  highWinStop: 97,
  basis: "Swing",
};

const allChecks = [
  "breadth", "liquid", "rs", "score", "trend", "notExtended", "risk", "pattern",
].map((key) => ({ key, pass: true }));

function makeRow(symbol, price, breadthPass = true, planOverride = plan) {
  const checks = allChecks.map((c) => ({ ...c, pass: c.key === "breadth" ? breadthPass : true }));
  const passed = checks.filter((c) => c.pass).length;
  return {
    symbol,
    name: "Test & Co <Ltd>",
    candleTimestamp: Date.parse("2026-12-24T10:00:00Z"),
    close: price,
    changePercent: 1.25,
    volume: 1000,
    values: {},
    price,
    livePercent: null,
    rs: 90,
    turnoverCr: 30,
    passesFloor: true,
    score: 12,
    readiness: {
      checks,
      passed,
      buyReady: passed === checks.length,
      setupReady: checks.filter((c) => !c.pass).every((c) => c.key === "breadth"),
      plan: planOverride,
    },
  };
}

function makePayload(rows) {
  return {
    mode: "completed",
    provisional: false,
    updatedAt: Date.now(),
    sessionDateKey: "2026-12-24",
    candleTimestamp: Date.parse("2026-12-24T10:00:00Z"),
    scanned: 100,
    breadth: { percent: 60, above: 60, covered: 100 },
    results: { leader: rows, fall4: [], ath: [] },
  };
}

test("cold start builds a silent baseline instead of firing a burst", () => {
  const { events, next } = evaluateStateChanges(makePayload([makeRow("AAA", 98)]), {});
  assert.equal(events.length, 0);
  assert.equal(next.AAA.entryKind, "waiting");
});

test("detects trigger, skip, stop cross and status changes, then deduplicates", () => {
  const baseline = evaluateStateChanges(makePayload([makeRow("AAA", 98)]), {}).next;

  const triggered = evaluateStateChanges(makePayload([makeRow("AAA", 101)]), baseline);
  assert.equal(triggered.events.length, 1);
  assert.match(triggered.events[0].reason, /Trigger crossed/);

  const skipped = evaluateStateChanges(makePayload([makeRow("AAA", 105)]), triggered.next);
  assert.equal(skipped.events.length, 1);
  assert.match(skipped.events[0].reason, /Past skip level/);

  const statusLost = evaluateStateChanges(makePayload([makeRow("AAA", 101, false)]), skipped.next);
  assert.equal(statusLost.events.length, 1);
  assert.match(statusLost.events[0].reason, /Status changed to Watch/);
  assert.match(statusLost.events[0].reason, /Trigger crossed/);

  const statusBack = evaluateStateChanges(makePayload([makeRow("AAA", 101, true)]), statusLost.next);
  assert.match(statusBack.events[0].reason, /Now Buy ready/);

  const stopCross = evaluateStateChanges(makePayload([makeRow("AAA", 94, true)]), statusBack.next);
  assert.match(stopCross.events[0].reason, /Stop-loss hit/);

  const again = evaluateStateChanges(makePayload([makeRow("AAA", 94, true)]), stopCross.next);
  assert.equal(again.events.length, 0);
});

test("detects T1 and T2 target hits once", () => {
  const baseline = evaluateStateChanges(makePayload([makeRow("AAA", 101)]), {}).next;
  const t1 = evaluateStateChanges(makePayload([makeRow("AAA", 111)]), baseline);
  assert.match(t1.events[0].reason, /Target 1 hit/);
  const t2 = evaluateStateChanges(makePayload([makeRow("AAA", 121)]), t1.next);
  assert.match(t2.events[0].reason, /Target 2 hit/);
  const again = evaluateStateChanges(makePayload([makeRow("AAA", 122)]), t2.next);
  assert.equal(again.events.length, 0);
});

test("detects removal from the ready/watch list and never repeats once cleared", () => {
  const baseline = evaluateStateChanges(makePayload([makeRow("AAA", 101)]), {}).next;
  const removed = evaluateStateChanges(makePayload([]), baseline);
  assert.equal(removed.events.length, 1);
  assert.match(removed.events[0].reason, /No longer in the ready\/watch list/);
  assert.deepEqual(removed.next, {});
});

test("builds an escaped, research-only Telegram state-change message with plan levels", () => {
  const baseline = evaluateStateChanges(makePayload([makeRow("AAA", 98)]), {}).next;
  const { events } = evaluateStateChanges(makePayload([makeRow("AAA", 101)]), baseline);
  const message = buildStateChangeMessage(events, makePayload(events.map((e) => e.row)));
  assert.match(message, /State change alert/);
  assert.match(message, /Test &amp; Co &lt;Ltd&gt;/);
  assert.match(message, /Trigger crossed/);
  assert.match(message, /Buy ready · short term/);
  assert.match(message, /Entry ₹100/);
  assert.match(message, /SL ₹95 \(-5\.0%\)/);
  assert.match(message, /Reference levels, not a recommendation/);
  assert.match(message, /not investment advice/);
  assert.match(message, /https:\/\/t\.me\/TradersAddaByRR/);
  assert.match(message, /https:\/\/traderspro\.trade\//);
});

test("admin test send can include baseline entries when explicitly requested", () => {
  const { events } = evaluateStateChanges(makePayload([makeRow("AAA", 101, true)]), {}, { includeBaseline: true });
  assert.equal(events.length, 1);
  assert.equal(events[0].status, "Buy ready · short term");
});
