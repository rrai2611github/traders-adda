import test from "node:test";
import assert from "node:assert/strict";
import { makeCall } from "../src/lib/signalCalls/callLog.ts";
import { captureAndEvaluateResearchEvidence, getResearchEvidenceReport } from "../src/lib/signalCalls/researchEvidenceServer.ts";
import {
  buildTradersAddaPickEvidenceCalls,
  buildResearchEvidence,
  buildResearchEvidenceReport,
  emptyEvidenceOutcomes,
  evaluateResearchEvidence,
} from "../src/lib/signalCalls/researchEvidence.ts";

const signalDate = "2026-01-05";
const timestamp = (date) => Date.parse(`${date}T10:00:00+05:30`);

function call(overrides = {}) {
  return makeCall({
    symbol: "TEST",
    name: "Test Ltd",
    surface: "qualifies",
    sessionDate: signalDate,
    calledAt: timestamp(signalDate),
    start: "same-session",
    statusLabel: "Buy ready · short term",
    statusKey: "buy-ready",
    statusReason: "Checks passed",
    horizon: "short",
    price: 100,
    buy: 100,
    stop: 90,
    target1: 115,
    target2: 130,
    rs: 80,
    breadth50: 40,
    passed: 8,
    total: 9,
    rating: 89,
    checks: [{ key: "trend", label: "Trend", pass: true }],
    dataAsOf: "5 Jan 2026",
    ...overrides,
  });
}

function nextWeekday(date) {
  let day = Date.parse(`${date}T00:00:00.000Z`);
  do {
    day += 86_400_000;
  } while ([0, 6].includes(new Date(day).getUTCDay()));
  return new Date(day).toISOString().slice(0, 10);
}

function makeSnapshot(symbol = "TEST", futureSessions = 60, sessionDateKey = signalDate) {
  const stock = [{
    t: timestamp(signalDate),
    open: 99,
    high: 101,
    low: 98,
    close: 100,
    volume: 1000,
  }];
  const benchmark = [{
    t: timestamp(signalDate),
    open: 199,
    high: 201,
    low: 198,
    close: 200,
    volume: 1000,
  }];
  let date = signalDate;
  for (let index = 0; index < futureSessions; index += 1) {
    date = nextWeekday(date);
    const close = index === 4 ? 110 : index === 19 ? 120 : index === 59 ? 130 : 100;
    stock.push({
      t: timestamp(date),
      open: 100,
      high: index === 4 ? 121 : 102,
      low: index === 4 ? 89 : 98,
      close,
      volume: 1000,
    });
    benchmark.push({
      t: timestamp(date),
      open: 200,
      high: 202,
      low: 198,
      close: index === 4 ? 210 : index === 19 ? 220 : index === 59 ? 240 : 200,
      volume: 1000,
    });
  }
  return {
    providerId: "yahoo",
    sessionDateKey,
    histories: new Map([[symbol, stock]]),
    benchmark,
    stock,
  };
}

test("only same-session completed-provider calls with matching stock and benchmark closes are frozen", () => {
  const snapshot = makeSnapshot();
  const result = buildResearchEvidence([
    call(),
    call({ symbol: "LATER", start: "next-session" }),
  ], snapshot, signalDate);
  assert.equal(result.records.length, 1);
  assert.equal(result.skippedSignals, 1);
  assert.equal(result.records[0].snapshot.entryClose, 100);
  assert.equal(result.records[0].snapshot.benchmarkClose, 200);
  assert.equal(result.records[0].snapshot.breadthBand, "35-to-under-50");
  assert.equal(result.records[0].snapshot.checks[0].key, "trend");

  assert.throws(() => buildResearchEvidence([call()], { ...snapshot, providerId: "mock" }, signalDate), /Simulated market data/);
  assert.throws(() => buildResearchEvidence([call()], snapshot, "2026-01-06"), /matching completed-session date/);
});

test("daily Traders Adda Picks are frozen only against the matching completed-session close", () => {
  const topPicks = {
    updatedAt: timestamp(signalDate),
    breadth50: 42,
    picks: [{
      symbol: "TEST",
      name: "Test Ltd",
      price: 100,
      buy: 101,
      stop: 94,
      target1: 115,
      target2: 125,
      rs: 82,
      analysis: {
        status: "Buy plan ready",
        verdict: "buy",
        headline: "Fresh breakout",
      },
    }],
  };
  const pickCalls = buildTradersAddaPickEvidenceCalls(topPicks, signalDate);
  const snapshot = makeSnapshot();
  const result = buildResearchEvidence(pickCalls, snapshot, signalDate);

  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].snapshot.surface, "traders-adda-picks");
  assert.equal(result.records[0].snapshot.horizon, "pick");
  assert.equal(result.records[0].snapshot.statusKey, "buy");
  assert.equal(result.records[0].snapshot.statusLabel, "Buy plan ready");
  assert.equal(result.records[0].snapshot.pickRank, 1);
  assert.equal(result.records[0].snapshot.entryClose, 100);
  const outcomes = evaluateResearchEvidence(result.records[0].snapshot, snapshot.stock, snapshot.benchmark, "2026-05-01");
  assert.equal(outcomes[5].stockReturnPercent, 10);
  const report = buildResearchEvidenceReport([{ ...result.records[0], outcomes }]);
  assert.equal(report.pickHistory.length, 1);
  assert.equal(report.pickHistory[0].rank, 1);
  assert.equal(report.pickHistory[0].statusLabel, "Buy plan ready");
  assert.equal(report.pickHistory[0].levels.entry, 101);
  assert.equal(report.pickHistory[0].outcomes[5].costAdjustedReturnPercent, 9.5);
  assert.equal(report.pickHistoryTruncated, false);
  assert.equal(buildResearchEvidence(pickCalls.map((item) => ({ ...item, price: 100.02 })), snapshot, signalDate).skippedSignals, 1);
});

test("fixed milestones use exact completed sessions, Nifty excess, estimated costs, and daily ranges", () => {
  const snapshot = makeSnapshot();
  const [record] = buildResearchEvidence([call()], snapshot, signalDate).records;
  const outcomes = evaluateResearchEvidence(record.snapshot, snapshot.stock, snapshot.benchmark, "2026-05-01");
  assert.equal(outcomes[5].state, "ready");
  assert.equal(outcomes[5].stockReturnPercent, 10);
  assert.equal(outcomes[5].costAdjustedReturnPercent, 9.5);
  assert.equal(outcomes[5].benchmarkReturnPercent, 5);
  assert.equal(outcomes[5].excessReturnPercent, 4.5);
  assert.equal(outcomes[5].maxAdverseMovePercent, -11);
  assert.equal(outcomes[5].maxFavorableMovePercent, 21);
  assert.equal(outcomes[20].stockReturnPercent, 20);
  assert.equal(outcomes[60].stockReturnPercent, 30);

  const pending = evaluateResearchEvidence(record.snapshot, snapshot.stock.slice(0, 3), snapshot.benchmark.slice(0, 3), "2026-01-08");
  assert.deepEqual([pending[5].state, pending[5].observedSessions], ["pending", 2]);

  const missing = snapshot.stock.filter((_, index) => index !== 2);
  const unavailable = evaluateResearchEvidence(record.snapshot, missing, snapshot.benchmark, "2026-05-01");
  assert.equal(unavailable[5].state, "unavailable");
  assert.match(unavailable[5].reason, /missing a completed session/);
  const revisedEntry = snapshot.stock.map((bar, index) => index === 0 ? { ...bar, close: 101 } : bar);
  const revised = evaluateResearchEvidence(record.snapshot, revisedEntry, snapshot.benchmark, "2026-05-01");
  assert.match(revised[5].reason, /frozen signal-session close/);
});

function readyRecord(symbol, sessionDate, breadth, id = `${symbol}-${sessionDate}`) {
  const snapshot = makeSnapshot(symbol, 60, sessionDate);
  const [base] = buildResearchEvidence([
    call({ symbol, breadth50: breadth, sessionDate, calledAt: timestamp(sessionDate) }),
  ], snapshot, sessionDate).records;
  const outcomes = emptyEvidenceOutcomes();
  let outcomeDate = sessionDate;
  for (let index = 0; index < 5; index += 1) outcomeDate = nextWeekday(outcomeDate);
  outcomes[5] = {
    sessions: 5,
    state: "ready",
    observedSessions: 5,
    asOfSessionDate: outcomeDate,
    stockReturnPercent: 5,
    costAdjustedReturnPercent: 4.5,
    benchmarkReturnPercent: 2,
    excessReturnPercent: 2.5,
    maxAdverseMovePercent: -3,
    maxFavorableMovePercent: 8,
  };
  return {
    ...base,
    id,
    outcomes,
  };
}

test("scorecard de-overlaps repeated symbols across cohorts and marks sub-threshold samples provisional", () => {
  const records = [
    readyRecord("REPEAT", signalDate, 30, "repeat-first"),
    readyRecord("REPEAT", "2026-01-07", 60, "repeat-second"),
    ...Array.from({ length: 99 }, (_, index) => readyRecord(`S${String(index).padStart(3, "0")}`, signalDate, 60)),
  ];
  const report = buildResearchEvidenceReport(records);
  const below = report.cohorts.find((cohort) => cohort.breadthBand === "below-35");
  const strong = report.cohorts.find((cohort) => cohort.breadthBand === "50-or-higher");
  assert.equal(below?.milestones[5].samples, 1);
  assert.equal(strong?.milestones[5].samples, 99);
  assert.equal(strong?.milestones[5].conclusive, false);

  const conclusive = buildResearchEvidenceReport([
    ...records,
    readyRecord("S100", signalDate, 60),
  ]);
  const readyCohort = conclusive.cohorts.find((cohort) => cohort.breadthBand === "50-or-higher");
  assert.equal(readyCohort?.milestones[5].samples, 100);
  assert.equal(readyCohort?.milestones[5].conclusive, true);
});

test("evidence persistence is first-write-wins and report reads validate stored snapshots", async () => {
  const market = makeSnapshot();
  const stored = new Map();
  const db = {
    async query(sql, values = []) {
      if (sql.includes("INSERT INTO research_signal_evidence")) {
        const incoming = JSON.parse(values[0]);
        let inserted = 0;
        for (const row of incoming) {
          assert.equal(row.session_date, signalDate);
          assert.equal(row.source_id, "yahoo");
          if (stored.has(row.id)) continue;
          stored.set(row.id, row);
          inserted += 1;
        }
        return { rows: [], rowCount: inserted };
      }
      if (sql.includes("WHERE outcomes->'5'")) {
        return { rows: [...stored.values()].filter((row) => Object.values(row.outcomes).some((outcome) => outcome.state === "pending")) };
      }
      if (sql.includes("UPDATE research_signal_evidence")) {
        const updates = JSON.parse(values[0]);
        for (const update of updates) stored.get(update.id).outcomes = update.outcomes;
        return { rows: [], rowCount: updates.length };
      }
      if (sql.includes("COUNT(*) OVER()")) {
        return {
          rows: [...stored.values()].map((row) => ({
            id: row.id,
            symbol: row.symbol,
            session_date: row.session_date,
            surface: row.surface,
            horizon: row.horizon,
            source_id: row.source_id,
            captured_at: row.captured_at,
            snapshot: row.snapshot,
            outcomes: row.outcomes,
            total_count: String(stored.size),
          })),
        };
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
  };

  const first = await captureAndEvaluateResearchEvidence([call()], market, db);
  assert.equal(first.capturedSignals, 1);
  assert.equal(first.updatedOutcomes, 0);
  assert.equal(stored.size, 1);
  const duplicate = await captureAndEvaluateResearchEvidence([call()], market, db);
  assert.equal(duplicate.capturedSignals, 0);
  assert.equal(stored.size, 1);

  const fifthSessionDate = new Date(market.stock[5].t).toISOString().slice(0, 10);
  const afterFiveSessions = { ...market, sessionDateKey: fifthSessionDate };
  await captureAndEvaluateResearchEvidence([], afterFiveSessions, db);
  assert.equal([...stored.values()][0].outcomes[5].state, "ready");
  const frozenFiveSessionReturn = [...stored.values()][0].outcomes[5].stockReturnPercent;

  const twentiethSessionDate = new Date(market.stock[20].t).toISOString().slice(0, 10);
  const revisedHistory = market.stock.map((bar, index) => index === 5 ? { ...bar, close: 140, high: 141 } : bar);
  const afterTwentySessions = {
    ...market,
    sessionDateKey: twentiethSessionDate,
    histories: new Map([["TEST", revisedHistory]]),
  };
  await captureAndEvaluateResearchEvidence([], afterTwentySessions, db);
  assert.equal([...stored.values()][0].outcomes[5].stockReturnPercent, frozenFiveSessionReturn);
  assert.equal([...stored.values()][0].outcomes[20].state, "ready");

  const otherProvider = { ...market, providerId: "kite" };
  const switched = await captureAndEvaluateResearchEvidence([], otherProvider, db);
  assert.equal(switched.updatedOutcomes, 1);
  assert.equal([...stored.values()][0].outcomes[5].state, "ready");
  assert.equal([...stored.values()][0].outcomes[60].state, "unavailable");
  assert.match([...stored.values()][0].outcomes[60].reason, /histories were not mixed/);

  const report = await getResearchEvidenceReport(db);
  assert.equal(report.totalCapturedSignals, 1);
  assert.equal(report.includedSignals, 1);
  assert.equal(report.cohorts[0].milestones[5].samples, 1);
});
