import type { Candle } from "../market/types.ts";
import { istDateKey } from "../market/marketHours.ts";
import type { TopPicksPayload } from "../screen/topPicksResults.ts";
import type { SignalCall } from "./callLog.ts";

export const EVIDENCE_MILESTONES = [5, 20, 60] as const;
export const EVIDENCE_MIN_SAMPLE = 100;
export const EVIDENCE_ROUND_TRIP_COST_PERCENT = 0.5;
export const EVIDENCE_MAX_REPORT_ROWS = 25_000;
export const EVIDENCE_MAX_PICK_HISTORY_ROWS = 100;

export type EvidenceMilestoneSessions = typeof EVIDENCE_MILESTONES[number];
export type EvidenceSurface = "top-10-research" | "qualifies" | "traders-adda-picks";
export type EvidenceHorizon = "short" | "mid" | "long" | "pick";
export type EvidenceBreadthBand = "below-35" | "35-to-under-50" | "50-or-higher" | "unavailable";

export type ResearchEvidenceCall = Omit<SignalCall, "surface" | "horizon" | "statusKey"> & {
  surface: SignalCall["surface"] | "traders-adda-picks";
  horizon?: EvidenceHorizon | null;
  statusKey?: string | null;
  pickRank?: number | null;
};

export interface EvidenceCheck {
  key: string;
  label: string;
  pass: boolean;
}

export interface ResearchEvidenceSnapshot {
  version: 1;
  callId: string;
  surface: EvidenceSurface;
  symbol: string;
  name: string;
  pickRank?: number | null;
  sessionDate: string;
  capturedAt: number;
  sourceId: string;
  horizon: EvidenceHorizon;
  dataAsOf: string | null;
  statusKey: string | null;
  statusLabel: string;
  statusReason: string | null;
  displayedPrice: number;
  entryClose: number;
  benchmarkClose: number;
  breadthPercent: number | null;
  breadthBand: EvidenceBreadthBand;
  relativeStrength: number | null;
  passed: number | null;
  total: number | null;
  rating: number | null;
  checks: EvidenceCheck[];
  levels: {
    entry: number | null;
    stop: number | null;
    target1: number | null;
    target2: number | null;
  };
}

export interface PendingEvidenceOutcome {
  sessions: EvidenceMilestoneSessions;
  state: "pending";
  observedSessions: number;
  asOfSessionDate: string | null;
}

export interface UnavailableEvidenceOutcome {
  sessions: EvidenceMilestoneSessions;
  state: "unavailable";
  observedSessions: number;
  asOfSessionDate: string | null;
  reason: string;
}

export interface ReadyEvidenceOutcome {
  sessions: EvidenceMilestoneSessions;
  state: "ready";
  observedSessions: number;
  asOfSessionDate: string;
  stockReturnPercent: number;
  costAdjustedReturnPercent: number;
  benchmarkReturnPercent: number;
  excessReturnPercent: number;
  maxAdverseMovePercent: number;
  maxFavorableMovePercent: number;
}

export type ResearchEvidenceOutcome = PendingEvidenceOutcome | UnavailableEvidenceOutcome | ReadyEvidenceOutcome;
export type ResearchEvidenceOutcomes = Record<EvidenceMilestoneSessions, ResearchEvidenceOutcome>;

export interface ResearchEvidenceRecord {
  id: string;
  symbol: string;
  sessionDate: string;
  surface: EvidenceSurface;
  horizon: EvidenceHorizon;
  sourceId: string;
  capturedAt: number;
  snapshot: ResearchEvidenceSnapshot;
  outcomes: ResearchEvidenceOutcomes;
}

export interface EvidenceCaptureResult {
  records: ResearchEvidenceRecord[];
  skippedSignals: number;
}

export interface EvidenceMilestoneSummary {
  sessions: EvidenceMilestoneSessions;
  samples: number;
  distinctSymbols: number;
  pendingSignals: number;
  unavailableSignals: number;
  conclusive: boolean;
  medianReturnAfterCostsPercent: number | null;
  medianExcessVsNiftyPercent: number | null;
  positiveAfterCostsPercent: number | null;
  medianAdverseMovePercent: number | null;
  medianFavorableMovePercent: number | null;
}

export interface EvidenceCohortSummary {
  surface: EvidenceSurface;
  horizon: EvidenceHorizon;
  breadthBand: EvidenceBreadthBand;
  statusKey: string;
  sourceId: string;
  signals: number;
  milestones: Record<EvidenceMilestoneSessions, EvidenceMilestoneSummary>;
}

export interface EvidencePickHistoryRow {
  id: string;
  symbol: string;
  name: string;
  sessionDate: string;
  rank: number | null;
  statusLabel: string;
  statusKey: string | null;
  statusReason: string | null;
  sourceId: string;
  entryClose: number;
  breadthPercent: number | null;
  levels: ResearchEvidenceSnapshot["levels"];
  outcomes: ResearchEvidenceOutcomes;
}

export interface ResearchEvidenceReport {
  asOfSessionDate: string | null;
  firstSessionDate: string | null;
  latestSessionDate: string | null;
  totalCapturedSignals: number;
  includedSignals: number;
  truncated: boolean;
  sources: string[];
  cohorts: EvidenceCohortSummary[];
  pickHistory: EvidencePickHistoryRow[];
  pickHistoryTruncated: boolean;
}

const VALID_HORIZONS = new Set<EvidenceHorizon>(["short", "mid", "long", "pick"]);
const VALID_SURFACES = new Set<EvidenceSurface>(["top-10-research", "qualifies", "traders-adda-picks"]);
const VALID_BREADTH_BANDS = new Set<EvidenceBreadthBand>(["below-35", "35-to-under-50", "50-or-higher", "unavailable"]);
const round2 = (value: number) => Math.round(value * 100) / 100;

export function breadthBand(percent: number | null): EvidenceBreadthBand {
  if (percent == null || !Number.isFinite(percent)) return "unavailable";
  if (percent < 35) return "below-35";
  if (percent < 50) return "35-to-under-50";
  return "50-or-higher";
}

export function emptyEvidenceOutcomes(): ResearchEvidenceOutcomes {
  return Object.fromEntries(EVIDENCE_MILESTONES.map((sessions) => [
    sessions,
    { sessions, state: "pending", observedSessions: 0, asOfSessionDate: null },
  ])) as ResearchEvidenceOutcomes;
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

function validPrice(value: number | null): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function finiteOrNull(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function sortedBenchmark(snapshot: { benchmark: Candle[] | null }): Candle[] {
  return [...(snapshot.benchmark ?? [])].sort((a, b) => a.t - b.t);
}

export function buildTradersAddaPickEvidenceCalls(
  topPicks: Pick<TopPicksPayload, "updatedAt" | "breadth50" | "picks">,
  sessionDate: string,
  capturedAt = topPicks.updatedAt,
): ResearchEvidenceCall[] {
  return topPicks.picks.map((pick, index) => ({
    id: `traders-adda-picks|${sessionDate}|${pick.symbol}`,
    symbol: pick.symbol,
    name: pick.name ?? pick.symbol,
    surface: "traders-adda-picks",
    sessionDate,
    calledAt: capturedAt,
    start: "same-session",
    statusLabel: pick.analysis.status,
    statusKey: pick.analysis.verdict,
    statusReason: pick.analysis.headline,
    horizon: "pick",
    pickRank: index + 1,
    price: pick.price,
    buy: pick.buy,
    stop: pick.stop,
    target1: pick.target1,
    target2: pick.target2,
    rs: pick.rs,
    breadth50: topPicks.breadth50,
    passed: null,
    total: null,
    rating: null,
    checks: [],
    dataAsOf: sessionDate,
  }));
}

export function buildResearchEvidence(
  calls: ReadonlyArray<ResearchEvidenceCall>,
  snapshot: {
    providerId: string;
    sessionDateKey: string;
    histories: Map<string, Candle[]>;
    benchmark: Candle[] | null;
  },
  sessionDate: string,
): EvidenceCaptureResult {
  if (!validDate(sessionDate) || sessionDate !== snapshot.sessionDateKey) {
    throw new Error("Research evidence requires a matching completed-session date.");
  }
  if (snapshot.providerId === "mock") throw new Error("Simulated market data cannot be recorded as research evidence.");

  const benchmark = sortedBenchmark(snapshot);
  const benchmarkByDate = new Map(benchmark.map((candle) => [istDateKey(candle.t), candle]));
  const benchmarkEntry = benchmarkByDate.get(sessionDate);
  if (!benchmarkEntry || !validPrice(benchmarkEntry.close)) {
    throw new Error("Research evidence requires a Nifty close for the completed signal session.");
  }

  const records: ResearchEvidenceRecord[] = [];
  let skippedSignals = 0;
  for (const call of calls) {
    const horizon = call.horizon ?? "short";
    if (
      call.start !== "same-session"
      || call.sessionDate !== sessionDate
      || !VALID_SURFACES.has(call.surface as EvidenceSurface)
      || !VALID_HORIZONS.has(horizon as EvidenceHorizon)
      || (call.surface === "traders-adda-picks" && (!Number.isInteger(call.pickRank) || Number(call.pickRank) < 1))
      || !validPrice(call.price)
    ) {
      skippedSignals += 1;
      continue;
    }

    const stockEntry = snapshot.histories.get(call.symbol)?.find((candle) => istDateKey(candle.t) === sessionDate);
    if (!stockEntry || !validPrice(stockEntry.close) || Math.abs(stockEntry.close - call.price) > 0.01) {
      skippedSignals += 1;
      continue;
    }

    const breadthPercent = finiteOrNull(call.breadth50);
    if (breadthPercent != null && (breadthPercent < 0 || breadthPercent > 100)) {
      skippedSignals += 1;
      continue;
    }
    const checks = Array.isArray(call.checks)
      ? call.checks.map(({ key, label, pass }) => ({ key, label, pass }))
      : [];
    const snapshotData: ResearchEvidenceSnapshot = {
      version: 1,
      callId: call.id,
      surface: call.surface as EvidenceSurface,
      symbol: call.symbol,
      name: call.name,
      ...(call.surface === "traders-adda-picks" ? { pickRank: call.pickRank ?? null } : {}),
      sessionDate,
      capturedAt: call.calledAt,
      sourceId: snapshot.providerId,
      horizon: horizon as EvidenceHorizon,
      dataAsOf: call.dataAsOf ?? null,
      statusKey: call.statusKey ?? null,
      statusLabel: call.statusLabel,
      statusReason: call.statusReason ?? null,
      displayedPrice: call.price,
      entryClose: stockEntry.close,
      benchmarkClose: benchmarkEntry.close,
      breadthPercent,
      breadthBand: breadthBand(breadthPercent),
      relativeStrength: finiteOrNull(call.rs),
      passed: typeof call.passed === "number" && Number.isInteger(call.passed) ? call.passed : null,
      total: typeof call.total === "number" && Number.isInteger(call.total) ? call.total : null,
      rating: typeof call.rating === "number" && Number.isInteger(call.rating) ? call.rating : null,
      checks,
      levels: {
        entry: finiteOrNull(call.buy),
        stop: finiteOrNull(call.stop),
        target1: finiteOrNull(call.target1),
        target2: finiteOrNull(call.target2),
      },
    };
    const id = `${snapshot.providerId}|${sessionDate}|${call.surface}|${horizon}|${call.symbol}`;
    records.push({
      id,
      symbol: call.symbol,
      sessionDate,
      surface: call.surface as EvidenceSurface,
      horizon: horizon as EvidenceHorizon,
      sourceId: snapshot.providerId,
      capturedAt: call.calledAt,
      snapshot: snapshotData,
      outcomes: emptyEvidenceOutcomes(),
    });
  }
  return { records, skippedSignals };
}

function unavailable(
  sessions: EvidenceMilestoneSessions,
  observedSessions: number,
  asOfSessionDate: string | null,
  reason: string,
): UnavailableEvidenceOutcome {
  return { sessions, state: "unavailable", observedSessions, asOfSessionDate, reason };
}

function pending(sessions: EvidenceMilestoneSessions, observedSessions: number, asOfSessionDate: string | null): PendingEvidenceOutcome {
  return { sessions, state: "pending", observedSessions, asOfSessionDate };
}

export function evaluateResearchEvidence(
  saved: ResearchEvidenceSnapshot,
  stockHistory: ReadonlyArray<Candle>,
  benchmarkHistory: ReadonlyArray<Candle>,
  completedThroughSessionDate: string,
): ResearchEvidenceOutcomes {
  const benchmarkByDate = new Map(benchmarkHistory.map((candle) => [istDateKey(candle.t), candle]));
  const stockByDate = new Map(stockHistory.map((candle) => [istDateKey(candle.t), candle]));
  const stockEntry = stockByDate.get(saved.sessionDate);
  const benchmarkEntry = benchmarkByDate.get(saved.sessionDate);
  if (
    !stockEntry || !benchmarkEntry
    || !validPrice(stockEntry.close) || !validPrice(benchmarkEntry.close)
    || Math.abs(stockEntry.close - saved.entryClose) > 0.01
    || Math.abs(benchmarkEntry.close - saved.benchmarkClose) > 0.01
  ) {
    return Object.fromEntries(EVIDENCE_MILESTONES.map((sessions) => [
      sessions,
      unavailable(sessions, 0, null, "The frozen signal-session close no longer matches the provider history."),
    ])) as ResearchEvidenceOutcomes;
  }
  const availableSessions = [...benchmarkByDate.keys()]
    .filter((date) => date > saved.sessionDate && date <= completedThroughSessionDate)
    .sort();

  return Object.fromEntries(EVIDENCE_MILESTONES.map((sessions) => {
    if (availableSessions.length < sessions) {
      return [sessions, pending(sessions, availableSessions.length, availableSessions.at(-1) ?? null)];
    }
    const windowDates = availableSessions.slice(0, sessions);
    const stockBars = windowDates.map((date) => stockByDate.get(date));
    const missingDate = windowDates.find((date, index) => !stockBars[index]);
    if (missingDate) {
      return [sessions, unavailable(
        sessions,
        windowDates.filter((date) => stockByDate.has(date)).length,
        windowDates.at(-1)!,
        `Stock history is missing a completed session (${missingDate}).`,
      )];
    }

    const bars = stockBars as Candle[];
    const benchmarkBars = windowDates.map((date) => benchmarkByDate.get(date));
    if (
      bars.some((bar) => !validPrice(bar.close) || !validPrice(bar.low) || !validPrice(bar.high))
      || benchmarkBars.some((bar) => !bar || !validPrice(bar.close))
      || !validPrice(saved.entryClose)
      || !validPrice(saved.benchmarkClose)
    ) {
      return [sessions, unavailable(sessions, sessions, windowDates.at(-1)!, "Price history contains an invalid close or range.")];
    }

    const lastStockClose = bars[bars.length - 1].close;
    const lastBenchmarkClose = benchmarkBars[benchmarkBars.length - 1]!.close;
    const stockReturnPercent = round2(((lastStockClose / saved.entryClose) - 1) * 100);
    const benchmarkReturnPercent = round2(((lastBenchmarkClose / saved.benchmarkClose) - 1) * 100);
    const costAdjustedReturnPercent = round2(stockReturnPercent - EVIDENCE_ROUND_TRIP_COST_PERCENT);
    const maxAdverseMovePercent = round2((Math.min(...bars.map((bar) => bar.low)) / saved.entryClose - 1) * 100);
    const maxFavorableMovePercent = round2((Math.max(...bars.map((bar) => bar.high)) / saved.entryClose - 1) * 100);
    return [sessions, {
      sessions,
      state: "ready",
      observedSessions: sessions,
      asOfSessionDate: windowDates.at(-1)!,
      stockReturnPercent,
      costAdjustedReturnPercent,
      benchmarkReturnPercent,
      excessReturnPercent: round2(costAdjustedReturnPercent - benchmarkReturnPercent),
      maxAdverseMovePercent,
      maxFavorableMovePercent,
    } satisfies ReadyEvidenceOutcome];
  })) as ResearchEvidenceOutcomes;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  values.sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  return round2(values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2);
}

function emptyMilestoneSummary(sessions: EvidenceMilestoneSessions, pendingSignals: number, unavailableSignals: number): EvidenceMilestoneSummary {
  return {
    sessions,
    samples: 0,
    distinctSymbols: 0,
    pendingSignals,
    unavailableSignals,
    conclusive: false,
    medianReturnAfterCostsPercent: null,
    medianExcessVsNiftyPercent: null,
    positiveAfterCostsPercent: null,
    medianAdverseMovePercent: null,
    medianFavorableMovePercent: null,
  };
}

export function buildResearchEvidenceReport(
  records: ReadonlyArray<ResearchEvidenceRecord>,
  totalCapturedSignals = records.length,
  truncated = false,
): ResearchEvidenceReport {
  const pickRecords = records
    .filter((record) => record.surface === "traders-adda-picks")
    .sort((a, b) =>
      b.sessionDate.localeCompare(a.sessionDate)
      || b.capturedAt - a.capturedAt
      || b.id.localeCompare(a.id));
  const pickHistory = pickRecords.slice(0, EVIDENCE_MAX_PICK_HISTORY_ROWS).map(({ id, snapshot, outcomes, sourceId }) => {
    const legacyRank = /(?:·\s*)#(\d+)$/.exec(snapshot.statusLabel)?.[1];
    const rank = snapshot.pickRank ?? (legacyRank ? Number(legacyRank) : null);
    return {
      id,
      symbol: snapshot.symbol,
      name: snapshot.name,
      sessionDate: snapshot.sessionDate,
      rank,
      statusLabel: snapshot.statusLabel.replace(/\s*·\s*#\d+$/, ""),
      statusKey: snapshot.statusKey,
      statusReason: snapshot.statusReason,
      sourceId,
      entryClose: snapshot.entryClose,
      breadthPercent: snapshot.breadthPercent,
      levels: snapshot.levels,
      outcomes,
    };
  });
  const nonOverlappingIds = new Map<EvidenceMilestoneSessions, Set<string>>();
  for (const sessions of EVIDENCE_MILESTONES) {
    const candidates = records
      .filter((record) => record.outcomes[sessions].state !== "pending" && record.outcomes[sessions].asOfSessionDate != null)
      .sort((a, b) => a.sessionDate.localeCompare(b.sessionDate) || a.symbol.localeCompare(b.symbol));
    const lastAcceptedThroughDate = new Map<string, string>();
    const accepted = new Set<string>();
    for (const record of candidates) {
      const key = `${record.sourceId}|${record.surface}|${record.horizon}|${record.symbol}`;
      const priorThroughDate = lastAcceptedThroughDate.get(key);
      if (priorThroughDate != null && record.sessionDate <= priorThroughDate) continue;
      const outcome = record.outcomes[sessions];
      if (outcome.asOfSessionDate != null) lastAcceptedThroughDate.set(key, outcome.asOfSessionDate);
      if (outcome.state === "ready") accepted.add(record.id);
    }
    nonOverlappingIds.set(sessions, accepted);
  }

  const groups = new Map<string, ResearchEvidenceRecord[]>();
  for (const record of records) {
    const { snapshot } = record;
    const key = [record.surface, record.horizon, snapshot.breadthBand, snapshot.statusKey ?? "unknown", record.sourceId].join("|");
    groups.set(key, [...(groups.get(key) ?? []), record]);
  }

  const cohorts: EvidenceCohortSummary[] = [...groups.entries()].map(([key, groupRecords]) => {
    const [surface, horizon, breadth, statusKey, sourceId] = key.split("|");
    const milestones = Object.fromEntries(EVIDENCE_MILESTONES.map((sessions) => {
      const outcomeRecords = groupRecords
        .filter((record) => record.outcomes[sessions].state === "ready" && nonOverlappingIds.get(sessions)?.has(record.id))
        .sort((a, b) => a.sessionDate.localeCompare(b.sessionDate) || a.symbol.localeCompare(b.symbol));
      const outcomes = outcomeRecords.map((record) => record.outcomes[sessions] as ReadyEvidenceOutcome);
      if (outcomes.length === 0) {
        return [sessions, emptyMilestoneSummary(
          sessions,
          groupRecords.filter((record) => record.outcomes[sessions].state === "pending").length,
          groupRecords.filter((record) => record.outcomes[sessions].state === "unavailable").length,
        )];
      }
      const medianReturnAfterCostsPercent = median(outcomes.map((outcome) => outcome.costAdjustedReturnPercent));
      const medianExcessVsNiftyPercent = median(outcomes.map((outcome) => outcome.excessReturnPercent));
      const positiveAfterCostsPercent = round2(outcomes.filter((outcome) => outcome.costAdjustedReturnPercent > 0).length / outcomes.length * 100);
      return [sessions, {
        sessions,
        samples: outcomes.length,
        distinctSymbols: new Set(outcomeRecords.map((record) => record.symbol)).size,
        pendingSignals: groupRecords.filter((record) => record.outcomes[sessions].state === "pending").length,
        unavailableSignals: groupRecords.filter((record) => record.outcomes[sessions].state === "unavailable").length,
        conclusive: outcomes.length >= EVIDENCE_MIN_SAMPLE,
        medianReturnAfterCostsPercent,
        medianExcessVsNiftyPercent,
        positiveAfterCostsPercent,
        medianAdverseMovePercent: median(outcomes.map((outcome) => outcome.maxAdverseMovePercent)),
        medianFavorableMovePercent: median(outcomes.map((outcome) => outcome.maxFavorableMovePercent)),
      }];
    })) as Record<EvidenceMilestoneSessions, EvidenceMilestoneSummary>;
    return {
      surface: surface as EvidenceSurface,
      horizon: horizon as EvidenceHorizon,
      breadthBand: breadth as EvidenceBreadthBand,
      statusKey,
      sourceId,
      signals: groupRecords.length,
      milestones,
    };
  }).sort((a, b) =>
    a.surface.localeCompare(b.surface)
    || a.horizon.localeCompare(b.horizon)
    || a.breadthBand.localeCompare(b.breadthBand)
    || a.statusKey.localeCompare(b.statusKey)
    || a.sourceId.localeCompare(b.sourceId));

  const dates = records.map((record) => record.sessionDate).sort();
  const observedDates = records
    .flatMap((record) => EVIDENCE_MILESTONES.map((sessions) => record.outcomes[sessions].asOfSessionDate))
    .filter((date): date is string => date != null)
    .sort();
  return {
    asOfSessionDate: observedDates.at(-1) ?? null,
    firstSessionDate: dates[0] ?? null,
    latestSessionDate: dates.at(-1) ?? null,
    totalCapturedSignals,
    includedSignals: records.length,
    truncated,
    sources: [...new Set(records.map((record) => record.sourceId))].sort(),
    cohorts,
    pickHistory,
    pickHistoryTruncated: truncated || pickRecords.length > EVIDENCE_MAX_PICK_HISTORY_ROWS,
  };
}

export function isResearchEvidenceSnapshot(value: unknown): value is ResearchEvidenceSnapshot {
  if (value == null || typeof value !== "object" || Array.isArray(value)) return false;
  const snapshot = value as Record<string, unknown>;
  const levels = snapshot.levels;
  return snapshot.version === 1
    && typeof snapshot.callId === "string"
    && VALID_SURFACES.has(snapshot.surface as EvidenceSurface)
    && typeof snapshot.symbol === "string"
    && /^[A-Z0-9&.-]{1,20}$/.test(snapshot.symbol)
    && typeof snapshot.name === "string"
    && (snapshot.pickRank === undefined || snapshot.pickRank === null || (Number.isInteger(snapshot.pickRank) && Number(snapshot.pickRank) > 0))
    && typeof snapshot.sessionDate === "string"
    && validDate(snapshot.sessionDate)
    && typeof snapshot.capturedAt === "number"
    && Number.isFinite(snapshot.capturedAt)
    && snapshot.capturedAt > 0
    && typeof snapshot.sourceId === "string"
    && snapshot.sourceId.length > 0
    && VALID_HORIZONS.has(snapshot.horizon as EvidenceHorizon)
    && (snapshot.dataAsOf === null || typeof snapshot.dataAsOf === "string")
    && typeof snapshot.statusLabel === "string"
    && (snapshot.statusKey === null || typeof snapshot.statusKey === "string")
    && (snapshot.statusReason === null || typeof snapshot.statusReason === "string")
    && validPrice(snapshot.displayedPrice as number)
    && validPrice(snapshot.entryClose as number)
    && validPrice(snapshot.benchmarkClose as number)
    && (snapshot.breadthPercent === null || (typeof snapshot.breadthPercent === "number" && Number.isFinite(snapshot.breadthPercent) && snapshot.breadthPercent >= 0 && snapshot.breadthPercent <= 100))
    && VALID_BREADTH_BANDS.has(snapshot.breadthBand as EvidenceBreadthBand)
    && (snapshot.relativeStrength === null || (typeof snapshot.relativeStrength === "number" && Number.isFinite(snapshot.relativeStrength)))
    && (snapshot.passed === null || (Number.isInteger(snapshot.passed) && Number(snapshot.passed) >= 0))
    && (snapshot.total === null || (Number.isInteger(snapshot.total) && Number(snapshot.total) > 0))
    && (snapshot.rating === null || (Number.isInteger(snapshot.rating) && Number(snapshot.rating) >= 0 && Number(snapshot.rating) <= 100))
    && Array.isArray(snapshot.checks)
    && snapshot.checks.every((check) =>
      check != null && typeof check === "object" && !Array.isArray(check)
      && typeof (check as Record<string, unknown>).key === "string"
      && typeof (check as Record<string, unknown>).label === "string"
      && typeof (check as Record<string, unknown>).pass === "boolean")
    && levels != null && typeof levels === "object" && !Array.isArray(levels)
    && ["entry", "stop", "target1", "target2"].every((key) => {
      const level = (levels as Record<string, unknown>)[key];
      return level === null || (typeof level === "number" && Number.isFinite(level) && level > 0);
    });
}

export function isResearchEvidenceOutcomes(value: unknown): value is ResearchEvidenceOutcomes {
  if (value == null || typeof value !== "object" || Array.isArray(value)) return false;
  const outcomes = value as Record<string, unknown>;
  return EVIDENCE_MILESTONES.every((sessions) => {
    const outcome = outcomes[sessions];
    if (outcome == null || typeof outcome !== "object" || Array.isArray(outcome)) return false;
    const item = outcome as Record<string, unknown>;
    if (item.sessions !== sessions || !Number.isInteger(item.observedSessions) || Number(item.observedSessions) < 0) return false;
    if (item.state === "pending") {
      return Number(item.observedSessions) <= sessions
        && (item.asOfSessionDate === null || (typeof item.asOfSessionDate === "string" && validDate(item.asOfSessionDate)));
    }
    if (item.state === "unavailable") {
      return typeof item.reason === "string"
        && item.reason.length > 0
        && (item.asOfSessionDate === null || (typeof item.asOfSessionDate === "string" && validDate(item.asOfSessionDate)));
    }
    return item.state === "ready"
      && item.observedSessions === sessions
      && typeof item.asOfSessionDate === "string"
      && validDate(item.asOfSessionDate)
      && ["stockReturnPercent", "costAdjustedReturnPercent", "benchmarkReturnPercent", "excessReturnPercent", "maxAdverseMovePercent", "maxFavorableMovePercent"]
        .every((key) => typeof item[key] === "number" && Number.isFinite(item[key]));
  });
}
