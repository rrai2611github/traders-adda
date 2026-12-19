import test from "node:test";
import assert from "node:assert/strict";
import {
  buildTop10ResearchSnapshot,
  compareTop10Research,
  readTop10ResearchHistory,
  saveTop10ResearchSnapshot,
  top10HistoryReadiness,
} from "../src/lib/screen/top10History.ts";

const checks = (trend, risk) => [
  { key: "trend", label: "Trend", pass: trend },
  { key: "risk", label: "Risk", pass: risk },
];

const candidate = (symbol, rating, rs, itemChecks) => ({
  row: { symbol, name: `${symbol} Ltd`, rs },
  status: {
    rating,
    passed: itemChecks.filter((check) => check.pass).length,
    total: itemChecks.length,
    checks: itemChecks,
  },
});

const quality = () => ({ truncated: [], excluded: [], historyFallback: [] });

test("history readiness only records complete closed scans and withholds stale or incomplete comparisons", () => {
  const source = {
    sessionDateKey: "2026-12-18",
    snapshotSessionDateKey: "2026-12-18",
    marketOpen: false,
    refreshFailure: null,
    unavailable: [],
    dataQuality: quality(),
  };
  assert.deepEqual(top10HistoryReadiness(source), { comparable: true, record: true, reason: null });
  assert.deepEqual(top10HistoryReadiness({ ...source, marketOpen: true }), {
    comparable: true,
    record: false,
    reason: "Live movement is not saved until the market session is complete.",
  });
  assert.equal(top10HistoryReadiness({ ...source, unavailable: ["MISSING"] }).comparable, false);
  assert.equal(top10HistoryReadiness({ ...source, snapshotSessionDateKey: "2026-12-17" }).record, false);
  assert.equal(top10HistoryReadiness({ ...source, refreshFailure: { at: 1, message: "failed" } }).comparable, false);
  assert.equal(top10HistoryReadiness({ ...source, dataQuality: { ...quality(), historyFallback: ["STALE"] } }).record, false);
  assert.equal(top10HistoryReadiness({ ...source, dataQuality: { ...quality(), truncated: [{ symbol: "A" }] } }).record, false);
  assert.equal(top10HistoryReadiness({ ...source, dataQuality: { ...quality(), excluded: [{ symbol: "A", reason: "invalid" }] } }).record, false);
});

test("snapshot stores ranked checklist and RS facts, and comparison reports new, dropped, rank, score and check changes", () => {
  const current = [
    candidate("NEW", 100, 95, checks(true, true)),
    candidate("ALPHA", 100, 82, checks(true, true)),
  ];
  const previous = {
    sessionDateKey: "2026-12-17",
    scannedAt: 1_800_000_000_000,
    breadthPercent: 60,
    sourceId: "yahoo",
    entries: [
      { symbol: "ALPHA", name: "ALPHA Ltd", rank: 1, rating: 50, passed: 1, total: 2, rs: 75, checks: checks(true, false) },
      { symbol: "DROPPED", name: "DROPPED Ltd", rank: 2, rating: 50, passed: 1, total: 2, rs: 70, checks: checks(true, false) },
    ],
  };
  const snapshot = buildTop10ResearchSnapshot(current, "2026-12-18", 1_800_086_400_000, 65, "yahoo");
  assert.deepEqual(snapshot.entries.map((entry) => [entry.symbol, entry.rank, entry.rating]), [
    ["NEW", 1, 100],
    ["ALPHA", 2, 100],
  ]);
  const comparison = compareTop10Research(current, previous);
  assert.equal(comparison.previousSessionDate, "2026-12-17");
  assert.deepEqual(comparison.dropped.map((entry) => entry.symbol), ["DROPPED"]);
  assert.equal(comparison.changes[0].newToTop10, true);
  assert.equal(comparison.changes[1].rankChange, -1);
  assert.equal(comparison.changes[1].ratingChange, 50);
  assert.equal(comparison.changes[1].rsChange, 7);
  assert.deepEqual(comparison.changes[1].changedChecks, [{ label: "Risk", nowPassing: true }]);
  assert.equal(compareTop10Research(current, null), null);
});

test("history read validates stored records and persistence keeps the newest valid scan for a session", async () => {
  const records = new Map();
  const db = {
    async query(sql, values) {
      if (sql.includes("INSERT INTO top10_research_snapshots")) {
        const [date, scannedAt, breadthPercent, sourceId, entries] = values;
        const old = records.get(date);
        if (!old || Date.parse(old.scanned_at) < Date.parse(scannedAt)) {
          records.set(date, {
            session_date: date,
            scanned_at: scannedAt,
            breadth_percent: breadthPercent,
            source_id: sourceId,
            entries: JSON.parse(entries),
          });
        }
        return { rows: [] };
      }
      if (sql.includes("FROM top10_research_snapshots")) {
        return {
          rows: [...records.values()]
            .sort((a, b) => b.session_date.localeCompare(a.session_date))
            .slice(0, values[0]),
        };
      }
      throw new Error("Unexpected database query.");
    },
  };
  const first = buildTop10ResearchSnapshot([candidate("ALPHA", 100, 80, checks(true, true))], "2026-12-18", 1_800_000_000_000, 60, "yahoo");
  const newer = { ...first, scannedAt: first.scannedAt + 60_000, breadthPercent: 62 };
  await saveTop10ResearchSnapshot(first, db);
  await saveTop10ResearchSnapshot(newer, db);

  const history = await readTop10ResearchHistory(db, 5);
  assert.equal(history.length, 1);
  assert.equal(history[0].scannedAt, newer.scannedAt);
  assert.equal(history[0].breadthPercent, 62);
  assert.equal(history[0].entries[0].symbol, "ALPHA");
  await assert.rejects(readTop10ResearchHistory(db, 0), /limit must be/);
});
