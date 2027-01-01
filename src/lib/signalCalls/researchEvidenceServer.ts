import type { Pool } from "pg";
import type { UniverseSnapshot } from "../market/universeSnapshot.ts";
import type { SignalCall } from "./callLog.ts";
import {
  EVIDENCE_MAX_REPORT_ROWS,
  buildResearchEvidence,
  buildResearchEvidenceReport,
  evaluateResearchEvidence,
  isResearchEvidenceOutcomes,
  isResearchEvidenceSnapshot,
  type ResearchEvidenceRecord,
  type ResearchEvidenceReport,
} from "./researchEvidence.ts";
import { requireAuthDb } from "../auth-db.ts";

type EvidenceDb = Pick<Pool, "query">;

interface EvidenceRow {
  id: string;
  symbol: string;
  session_date: string | Date;
  surface: string;
  horizon: string;
  source_id: string;
  captured_at: string | Date;
  snapshot: unknown;
  outcomes: unknown;
}

function parseJson(value: unknown, label: string): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    throw new Error(`Stored research evidence ${label} is not valid JSON.`);
  }
}

function dateKey(value: string | Date): string {
  const date = value instanceof Date ? value.toISOString().slice(0, 10) : value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Stored research evidence has an invalid session date.");
  return date;
}

function timestamp(value: string | Date): number {
  const at = value instanceof Date ? value.getTime() : Date.parse(value);
  if (!Number.isFinite(at) || at <= 0) throw new Error("Stored research evidence has an invalid capture time.");
  return at;
}

function parseRow(row: EvidenceRow): ResearchEvidenceRecord {
  const snapshot = parseJson(row.snapshot, "snapshot");
  const outcomes = parseJson(row.outcomes, "outcomes");
  if (!isResearchEvidenceSnapshot(snapshot) || !isResearchEvidenceOutcomes(outcomes)) {
    throw new Error(`Stored research evidence ${row.id} failed validation.`);
  }
  const sessionDate = dateKey(row.session_date);
  const capturedAt = timestamp(row.captured_at);
  const expectedId = `${snapshot.sourceId}|${sessionDate}|${snapshot.surface}|${snapshot.horizon}|${snapshot.symbol}`;
  if (
    row.id !== expectedId
    || row.symbol !== snapshot.symbol
    || row.surface !== snapshot.surface
    || row.horizon !== snapshot.horizon
    || row.source_id !== snapshot.sourceId
    || sessionDate !== snapshot.sessionDate
    || capturedAt !== snapshot.capturedAt
  ) {
    throw new Error(`Stored research evidence ${row.id} does not match its frozen snapshot.`);
  }
  return {
    id: row.id,
    symbol: row.symbol,
    sessionDate,
    surface: snapshot.surface,
    horizon: snapshot.horizon,
    sourceId: row.source_id,
    capturedAt,
    snapshot,
    outcomes: outcomes as ResearchEvidenceRecord["outcomes"],
  };
}

export interface EvidenceCaptureStatus {
  status: "completed";
  capturedSignals: number;
  skippedSignals: number;
  updatedOutcomes: number;
  reason: string | null;
}

export async function captureAndEvaluateResearchEvidence(
  calls: ReadonlyArray<SignalCall>,
  snapshot: UniverseSnapshot,
  db: EvidenceDb = requireAuthDb(),
): Promise<EvidenceCaptureStatus> {
  const captured = buildResearchEvidence(calls, snapshot, snapshot.sessionDateKey);
  let capturedSignals = 0;
  if (captured.records.length) {
    const values = captured.records.map((record) => ({
      id: record.id,
      session_date: record.sessionDate,
      symbol: record.symbol,
      surface: record.surface,
      horizon: record.horizon,
      source_id: record.sourceId,
      captured_at: new Date(record.capturedAt).toISOString(),
      snapshot: record.snapshot,
      outcomes: record.outcomes,
    }));
    const inserted = await db.query(
      `INSERT INTO research_signal_evidence
        (id, session_date, symbol, surface, horizon, source_id, captured_at, snapshot, outcomes)
       SELECT id, session_date::date, symbol, surface, horizon, source_id, captured_at::timestamptz, snapshot, outcomes
       FROM jsonb_to_recordset($1::jsonb) AS incoming(
         id text, session_date text, symbol text, surface text, horizon text, source_id text,
         captured_at text, snapshot jsonb, outcomes jsonb
       )
       ON CONFLICT (id) DO NOTHING`,
      [JSON.stringify(values)],
    );
    capturedSignals = inserted.rowCount ?? 0;
  }

  const pendingRows = await db.query<EvidenceRow>(
    `SELECT id, symbol, session_date, surface, horizon, source_id, captured_at, snapshot, outcomes
     FROM research_signal_evidence
     WHERE outcomes->'5'->>'state' = 'pending'
        OR outcomes->'20'->>'state' = 'pending'
        OR outcomes->'60'->>'state' = 'pending'
     ORDER BY session_date ASC, id ASC`,
  );
  const updates: { id: string; outcomes: ResearchEvidenceRecord["outcomes"] }[] = [];
  for (const row of pendingRows.rows) {
    const record = parseRow(row);
    if (record.sourceId !== snapshot.providerId) {
      const next = { ...record.outcomes };
      for (const sessions of [5, 20, 60] as const) {
        const outcome = next[sessions];
        if (outcome.state === "pending") {
          next[sessions] = {
            sessions,
            state: "unavailable",
            observedSessions: outcome.observedSessions,
            asOfSessionDate: null,
            reason: "The active price provider differs from the frozen signal source; histories were not mixed.",
          };
        }
      }
      updates.push({ id: record.id, outcomes: next });
      continue;
    }
    const calculated = evaluateResearchEvidence(
      record.snapshot,
      snapshot.histories.get(record.symbol) ?? [],
      snapshot.benchmark ?? [],
      snapshot.sessionDateKey,
    );
    const next = { ...record.outcomes };
    for (const sessions of [5, 20, 60] as const) {
      if (next[sessions].state === "pending") next[sessions] = calculated[sessions];
    }
    if (JSON.stringify(next) !== JSON.stringify(record.outcomes)) updates.push({ id: record.id, outcomes: next });
  }
  if (updates.length) {
    await db.query(
      `UPDATE research_signal_evidence AS saved
       SET outcomes = incoming.outcomes
       FROM jsonb_to_recordset($1::jsonb) AS incoming(id text, outcomes jsonb)
       WHERE saved.id = incoming.id`,
      [JSON.stringify(updates)],
    );
  }
  return {
    status: "completed",
    capturedSignals,
    skippedSignals: captured.skippedSignals,
    updatedOutcomes: updates.length,
    reason: null,
  };
}

export async function getResearchEvidenceReport(db: EvidenceDb = requireAuthDb()): Promise<ResearchEvidenceReport> {
  const result = await db.query<EvidenceRow & { total_count: string }>(
    `SELECT id, symbol, session_date, surface, horizon, source_id, captured_at, snapshot, outcomes,
            COUNT(*) OVER()::text AS total_count
     FROM research_signal_evidence
     ORDER BY session_date DESC, captured_at DESC, id DESC
     LIMIT $1`,
    [EVIDENCE_MAX_REPORT_ROWS],
  );
  const records = result.rows.map(parseRow);
  const totalCapturedSignals = Number(result.rows[0]?.total_count ?? 0);
  if (!Number.isSafeInteger(totalCapturedSignals) || totalCapturedSignals < records.length) {
    throw new Error("Research evidence count is invalid.");
  }
  return buildResearchEvidenceReport(records, totalCapturedSignals, totalCapturedSignals > records.length);
}
