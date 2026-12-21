import test from "node:test";
import assert from "node:assert/strict";
import { callHistoryFor, exitLabelFor, makeCall, mergeCalls } from "../src/lib/signalCalls/callLog.ts";

const AT = Date.parse("2026-05-20T04:00:00.000Z");
const DAY = "2026-05-20";

function call(overrides = {}) {
  return makeCall({
    symbol: "TEST",
    name: "Test Ltd",
    surface: "email",
    sessionDate: DAY,
    calledAt: AT,
    start: "same-session",
    statusLabel: "Ready",
    price: 100,
    buy: 100,
    stop: 88,
    target1: 120,
    target2: null,
    rs: 80,
    breadth50: 45,
    passed: 8,
    total: 8,
    dataAsOf: null,
    ...overrides,
  });
}

const bars = [
  { date: "2026-05-20", open: 100, high: 105, low: 99, close: 102 },
  { date: "2026-05-21", open: 87, high: 90, low: 85, close: 88 },
];
const nifty = bars.map((bar) => ({ ...bar }));

test("first write wins on repeat scans or re-sent emails", () => {
  const first = call();
  const repeat = call({ calledAt: AT + 60_000 });
  const { calls, added } = mergeCalls([], [first, repeat]);
  assert.equal(added, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].calledAt, AT);
});

test("unusable calls are rejected rather than stored", () => {
  assert.throws(() => call({ price: 0 }), /positive price/);
  assert.throws(() => call({ symbol: "bad symbol" }), /valid symbol/);
  assert.throws(() => call({ sessionDate: "20-05-2026" }), /valid session date/);
});

test("call history replays the stop rule and labels it as a rule exit", () => {
  const history = callHistoryFor("TEST", [call()], () => bars, nifty);
  assert.equal(history.length, 1);
  assert.equal(history[0].score.state, "stopped");
  assert.equal(history[0].score.exitDay, "2026-05-21");
  assert.equal(history[0].score.exitPrice, 87);
  assert.equal(history[0].score.returnPercent, -13);
  assert.match(history[0].exitLabel, /Rule exit · stop 2026-05-21/);
  assert.equal(exitLabelFor(history[0].score), history[0].exitLabel);
});

test("an intraday call starts scoring from the next finished session", () => {
  const safeBars = [
    bars[0],
    { date: "2026-05-21", open: 95, high: 101, low: 94, close: 99 },
  ];
  const history = callHistoryFor("TEST", [call({ start: "next-session" })], () => safeBars, safeBars);
  assert.equal(history[0].score.state, "open");
  assert.equal(history[0].score.sessions, 1);
});

test("history is filtered by symbol and newest call first", () => {
  const older = call({ statusLabel: "Ready", calledAt: AT });
  const newer = call({ statusLabel: "Just broke out", calledAt: AT + 60_000 });
  const other = call({ symbol: "OTHER", statusLabel: "Ready" });
  const history = callHistoryFor("TEST", [other, older, newer], () => bars, nifty);
  assert.deepEqual(history.map((row) => row.call.statusLabel), ["Just broke out", "Ready"]);
});

test("missing or unfinished prices are described as limitations, not outcomes", () => {
  assert.equal(exitLabelFor(callHistoryFor("TEST", [call()], () => [], nifty)[0].score), "Outcome unavailable");
  const freshCall = call({ sessionDate: "2026-05-22" });
  assert.equal(exitLabelFor(callHistoryFor("TEST", [freshCall], () => bars, nifty)[0].score), "Awaiting a finished session");
});
