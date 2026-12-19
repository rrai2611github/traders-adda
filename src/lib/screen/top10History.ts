import type { Pool } from "pg";
import type { SnapshotDataQuality, RefreshFailure } from "../market/historyQuality.ts";
import type { RatedCheck } from "./buyingStatus.ts";
import type { RatedResearchCandidate } from "./commandCenter.ts";

export interface Top10ResearchHistoryEntry {
  symbol: string;
  name: string;
  rank: number;
  rating: number;
  passed: number;
  total: number;
  rs: number | null;
  checks: RatedCheck[];
}

export interface Top10ResearchSnapshot {
  sessionDateKey: string;
  scannedAt: number;
  breadthPercent: number | null;
  sourceId: string;
  entries: Top10ResearchHistoryEntry[];
}

export interface Top10HistoryReadinessInput {
  sessionDateKey: string;
  snapshotSessionDateKey: string;
  marketOpen: boolean;
  refreshFailure: RefreshFailure | null;
  unavailable: ReadonlyArray<string>;
  dataQuality: SnapshotDataQuality;
}

export interface Top10HistoryReadiness {
  comparable: boolean;
  record: boolean;
  reason: string | null;
}

export interface Top10CheckChange {
  label: string;
  nowPassing: boolean;
}

export interface Top10ResearchChange {
  symbol: string;
  rank: number;
  previousRank: number | null;
  rankChange: number | null;
  ratingChange: number | null;
  rsChange: number | null;
  newToTop10: boolean;
  changedChecks: Top10CheckChange[];
}

export interface Top10ResearchComparison {
  previousSessionDate: string;
  changes: Top10ResearchChange[];
  dropped: Top10ResearchHistoryEntry[];
}

type Top10HistoryDatabase = Pick<Pool, "query">;

interface Top10HistoryRow {
  session_date: string | Date;
  scanned_at: string | Date;
  breadth_percent: string | number | null;
  source_id: string;
  entries: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function validDateKey(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

function parseHistoryEntries(value: unknown): Top10ResearchHistoryEntry[] {
  let entries = value;
  if (typeof entries === "string") {
    try {
      entries = JSON.parse(entries) as unknown;
    } catch {
      throw new Error("Stored Top 10 history entries are not valid JSON.");
    }
  }
  if (!Array.isArray(entries) || entries.length > 10) {
    throw new Error("Stored Top 10 history entries must be an array of at most 10 stocks.");
  }

  const seen = new Set<string>();
  return entries.map((value, index) => {
    if (!isRecord(value)) throw new Error("Stored Top 10 history entry is invalid.");
    const { symbol, name, rank, rating, passed, total, rs, checks } = value;
    if (
      typeof symbol !== "string" || symbol.length === 0 || seen.has(symbol)
      || typeof name !== "string"
      || !Number.isInteger(rank) || Number(rank) !== index + 1
      || !Number.isInteger(rating) || Number(rating) < 0 || Number(rating) > 100
      || !Number.isInteger(passed) || Number(passed) < 0
      || !Number.isInteger(total) || Number(total) <= 0 || Number(passed) > Number(total)
      || Number(rating) !== Math.round((Number(passed) / Number(total)) * 100)
      || (rs !== null && (typeof rs !== "number" || !Number.isFinite(rs)))
      || !Array.isArray(checks) || checks.length !== total
    ) {
      throw new Error(`Stored Top 10 history entry ${index + 1} is invalid.`);
    }
    const parsedChecks = checks.map((check) => {
      if (!isRecord(check) || typeof check.key !== "string" || typeof check.label !== "string" || typeof check.pass !== "boolean") {
        throw new Error(`Stored Top 10 history check for ${symbol} is invalid.`);
      }
      return { key: check.key, label: check.label, pass: check.pass };
    });
    if (parsedChecks.filter((check) => check.pass).length !== passed) {
      throw new Error(`Stored Top 10 history score for ${symbol} does not match its checks.`);
    }
    seen.add(symbol);
    return {
      symbol,
      name,
      rank: Number(rank),
      rating: Number(rating),
      passed: Number(passed),
      total: Number(total),
      rs: rs === null ? null : Number(rs),
      checks: parsedChecks,
    };
  });
}

export function top10HistoryReadiness(input: Top10HistoryReadinessInput): Top10HistoryReadiness {
  if (input.refreshFailure) return { comparable: false, record: false, reason: "The latest scan refresh failed." };
  if (input.snapshotSessionDateKey !== input.sessionDateKey) {
    return { comparable: false, record: false, reason: "The scan does not match the displayed session." };
  }
  if (input.unavailable.length > 0) return { comparable: false, record: false, reason: "Some stock data was unavailable." };
  if (input.dataQuality.excluded.length > 0) return { comparable: false, record: false, reason: "Some stock histories were excluded." };
  if (input.dataQuality.historyFallback.length > 0) return { comparable: false, record: false, reason: "Some stock histories are using stale fallback data." };
  if (input.dataQuality.truncated.length > 0) return { comparable: false, record: false, reason: "Some stock histories were truncated for data quality." };
  return {
    comparable: true,
    record: !input.marketOpen,
    reason: input.marketOpen ? "Live movement is not saved until the market session is complete." : null,
  };
}

export function buildTop10ResearchSnapshot(
  candidates: ReadonlyArray<RatedResearchCandidate>,
  sessionDateKey: string,
  scannedAt: number,
  breadthPercent: number | null,
  sourceId: string,
): Top10ResearchSnapshot {
  if (!validDateKey(sessionDateKey)) throw new Error("Top 10 history requires a valid session date.");
  if (!Number.isFinite(scannedAt) || scannedAt <= 0) throw new Error("Top 10 history requires a valid scan timestamp.");
  if (breadthPercent != null && (!Number.isFinite(breadthPercent) || breadthPercent < 0 || breadthPercent > 100)) {
    throw new Error("Top 10 history breadth must be between 0 and 100.");
  }
  if (!sourceId) throw new Error("Top 10 history requires a data source identifier.");
  return {
    sessionDateKey,
    scannedAt,
    breadthPercent,
    sourceId,
    entries: candidates.map(({ row, status }, index) => ({
      symbol: row.symbol,
      name: row.name,
      rank: index + 1,
      rating: status.rating,
      passed: status.passed,
      total: status.total,
      rs: row.rs != null && Number.isFinite(row.rs) ? row.rs : null,
      checks: status.checks.map(({ key, label, pass }) => ({ key, label, pass })),
    })),
  };
}

export function compareTop10Research(
  candidates: ReadonlyArray<RatedResearchCandidate>,
  previous: Top10ResearchSnapshot | null,
): Top10ResearchComparison | null {
  if (!previous) return null;
  const previousBySymbol = new Map(previous.entries.map((entry) => [entry.symbol, entry]));
  const currentSymbols = new Set(candidates.map(({ row }) => row.symbol));
  const changes = candidates.map(({ row, status }, index): Top10ResearchChange => {
    const previousEntry = previousBySymbol.get(row.symbol);
    if (!previousEntry) {
      return {
        symbol: row.symbol,
        rank: index + 1,
        previousRank: null,
        rankChange: null,
        ratingChange: null,
        rsChange: null,
        newToTop10: true,
        changedChecks: [],
      };
    }
    const oldChecks = new Map(previousEntry.checks.map((check) => [check.key, check.pass]));
    return {
      symbol: row.symbol,
      rank: index + 1,
      previousRank: previousEntry.rank,
      rankChange: previousEntry.rank - index - 1,
      ratingChange: status.rating - previousEntry.rating,
      rsChange: row.rs != null && Number.isFinite(row.rs) && previousEntry.rs != null
        ? row.rs - previousEntry.rs
        : null,
      newToTop10: false,
      changedChecks: status.checks
        .filter((check) => oldChecks.has(check.key) && oldChecks.get(check.key) !== check.pass)
        .map((check) => ({ label: check.label, nowPassing: check.pass })),
    };
  });
  return {
    previousSessionDate: previous.sessionDateKey,
    changes,
    dropped: previous.entries.filter((entry) => !currentSymbols.has(entry.symbol)),
  };
}

export async function saveTop10ResearchSnapshot(snapshot: Top10ResearchSnapshot, db: Top10HistoryDatabase): Promise<void> {
  await db.query(
    `INSERT INTO top10_research_snapshots (session_date, scanned_at, breadth_percent, source_id, entries)
     VALUES ($1, $2, $3, $4, $5::jsonb)
     ON CONFLICT (session_date) DO UPDATE SET
       scanned_at = EXCLUDED.scanned_at,
       breadth_percent = EXCLUDED.breadth_percent,
       source_id = EXCLUDED.source_id,
       entries = EXCLUDED.entries
     WHERE top10_research_snapshots.scanned_at < EXCLUDED.scanned_at`,
    [
      snapshot.sessionDateKey,
      new Date(snapshot.scannedAt).toISOString(),
      snapshot.breadthPercent,
      snapshot.sourceId,
      JSON.stringify(snapshot.entries),
    ],
  );
}

export async function readTop10ResearchHistory(db: Top10HistoryDatabase, limit = 31): Promise<Top10ResearchSnapshot[]> {
  if (!Number.isInteger(limit) || limit < 1 || limit > 252) throw new Error("Top 10 history limit must be from 1 to 252 sessions.");
  const result = await db.query<Top10HistoryRow>(
    `SELECT session_date, scanned_at, breadth_percent, source_id, entries
     FROM top10_research_snapshots
     ORDER BY session_date DESC
     LIMIT $1`,
    [limit],
  );
  return result.rows.map((row) => {
    const sessionDateKey = row.session_date instanceof Date
      ? row.session_date.toISOString().slice(0, 10)
      : row.session_date;
    const scannedAt = row.scanned_at instanceof Date ? row.scanned_at.getTime() : Date.parse(row.scanned_at);
    const breadthPercent = row.breadth_percent == null ? null : Number(row.breadth_percent);
    if (
      !validDateKey(sessionDateKey)
      || !Number.isFinite(scannedAt)
      || scannedAt <= 0
      || (breadthPercent != null && (!Number.isFinite(breadthPercent) || breadthPercent < 0 || breadthPercent > 100))
      || typeof row.source_id !== "string"
      || row.source_id.length === 0
    ) {
      throw new Error("Stored Top 10 history snapshot metadata is invalid.");
    }
    return {
      sessionDateKey,
      scannedAt,
      breadthPercent,
      sourceId: row.source_id,
      entries: parseHistoryEntries(row.entries),
    };
  });
}
