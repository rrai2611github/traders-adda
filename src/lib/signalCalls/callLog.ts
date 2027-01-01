import { appendFileSync, copyFileSync, mkdirSync, readFileSync, readdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import type { Pool } from "pg";
import type { BuyHorizon } from "../screen/horizonSignal.ts";
import type { StatusSide } from "../screen/stockStatus.ts";
import type { TradeStatusKey } from "../screen/tradeStatus.ts";
import { istDateKey } from "../market/marketHours.ts";
import { scoreEntry, type Bar, type RadarEntry, type Score } from "../radar/radar.ts";

/**
 * A saved call is a fact about what the app put in front of members: the day, the stock, the status and the plan it showed. It is not a
 * prediction. Outcomes are never stored — they are recomputed from finished daily prices with the same rule replay the email track
 * record uses, so a call's result cannot quietly change just because somebody edited a note.
 */
export type CallSurface = "email" | "top-10-research" | "qualifies";
export type CallStart = "same-session" | "next-session";

export interface SignalCall {
  id: string;
  symbol: string;
  name: string;
  surface: CallSurface;
  sessionDate: string;
  calledAt: number;
  /** Same-session for a pre-open call or a completed scan; next-session for intraday calls. */
  start: CallStart;
  statusLabel: string;
  /** Frozen at call time so later rule changes never rewrite what a member saw. */
  statusKey?: TradeStatusKey;
  statusSide?: StatusSide;
  horizon?: BuyHorizon | null;
  statusReason?: string | null;
  price: number;
  buy: number | null;
  stop: number | null;
  target1: number | null;
  target2: number | null;
  rs: number | null;
  breadth50: number | null;
  passed: number | null;
  total: number | null;
  rating?: number | null;
  checks?: { key: string; label: string; pass: boolean }[];
  dataAsOf: string | null;
}

export interface CallHistoryRow {
  call: SignalCall;
  score: Score;
  /** Plain-language rule exit, without pretending an exit message was sent. */
  exitLabel: string;
}

export interface CallHistoryPayload {
  asOf: string | null;
  calls: CallHistoryRow[];
}

const DIR = join(process.cwd(), ".cache");
const FILE = join(DIR, "signal-calls.jsonl");
const BACKUPS = join(DIR, "backups");
const HISTORY = join(DIR, "history10y");
const MAX_CALLS = 2000;
const KEEP_BACKUPS = 30;
const SYMBOL_RE = /^[A-Z0-9&.-]{1,20}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export type SignalCallDb = Pick<Pool, "query">;

const numberOrNull = (value: number | null | undefined): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

export function callId(input: Pick<SignalCall, "surface" | "sessionDate" | "symbol" | "statusLabel">): string {
  return `${input.surface}|${input.sessionDate}|${input.symbol}|${input.statusLabel}`;
}

/** Validates and normalises one call. Throws on unusable data so a bad row is never silently saved. */
export function makeCall(input: Omit<SignalCall, "id">): SignalCall {
  const symbol = input.symbol.trim().toUpperCase();
  if (!SYMBOL_RE.test(symbol)) throw new Error("A saved call needs a valid symbol.");
  if (!DATE_RE.test(input.sessionDate)) throw new Error("A saved call needs a valid session date.");
  if (input.surface !== "email" && input.surface !== "top-10-research" && input.surface !== "qualifies") throw new Error("Unknown call surface.");
  if (input.start !== "same-session" && input.start !== "next-session") throw new Error("Unknown call start.");
  if (!Number.isFinite(input.price) || input.price <= 0) throw new Error("A saved call needs a positive price.");
  if (!Number.isFinite(input.calledAt) || input.calledAt <= 0) throw new Error("A saved call needs a timestamp.");
  if (input.rating != null && (!Number.isInteger(input.rating) || input.rating < 0 || input.rating > 100)) {
    throw new Error("A saved call rating must be a whole percentage.");
  }
  if (input.checks?.some((check) => !check.key.trim() || !check.label.trim() || typeof check.pass !== "boolean")) {
    throw new Error("A saved call check is invalid.");
  }
  return {
    ...input,
    id: callId({ surface: input.surface, sessionDate: input.sessionDate, symbol, statusLabel: input.statusLabel }),
    symbol,
    name: input.name?.trim() || symbol,
    price: input.price,
    calledAt: input.calledAt,
    statusKey: input.statusKey,
    statusSide: input.statusSide,
    horizon: input.horizon ?? null,
    statusReason: input.statusReason?.trim() || null,
    rs: numberOrNull(input.rs),
    breadth50: numberOrNull(input.breadth50),
    passed: numberOrNull(input.passed),
    total: numberOrNull(input.total),
    rating: numberOrNull(input.rating),
    checks: input.checks?.map(({ key, label, pass }) => ({ key, label, pass })),
    buy: numberOrNull(input.buy),
    stop: numberOrNull(input.stop),
    target1: numberOrNull(input.target1),
    target2: numberOrNull(input.target2),
    dataAsOf: input.dataAsOf?.trim() || null,
  };
}

/** First write wins: a repeat scan or a re-sent email must not rewrite history. */
export function mergeCalls(
  existing: ReadonlyArray<SignalCall>,
  incoming: ReadonlyArray<SignalCall>,
): { calls: SignalCall[]; added: number } {
  const seen = new Set(existing.map((call) => call.id));
  const calls = [...existing];
  let added = 0;
  for (const call of incoming) {
    if (!call || seen.has(call.id)) continue;
    seen.add(call.id);
    calls.push(call);
    added += 1;
  }
  calls.sort((a, b) => b.calledAt - a.calledAt || a.symbol.localeCompare(b.symbol));
  return { calls: calls.slice(0, MAX_CALLS), added };
}

function isCall(value: unknown): value is SignalCall {
  if (value == null || typeof value !== "object" || Array.isArray(value)) return false;
  const call = value as Record<string, unknown>;
  return typeof call.id === "string" && typeof call.symbol === "string" && SYMBOL_RE.test(call.symbol)
    && typeof call.name === "string" && typeof call.sessionDate === "string" && DATE_RE.test(call.sessionDate)
    && (call.surface === "email" || call.surface === "top-10-research" || call.surface === "qualifies")
    && (call.start === "same-session" || call.start === "next-session")
    && typeof call.statusLabel === "string" && typeof call.price === "number" && call.price > 0
    && typeof call.calledAt === "number" && call.calledAt > 0
    && (call.rating == null || (typeof call.rating === "number" && Number.isInteger(call.rating) && call.rating >= 0 && call.rating <= 100))
    && (call.checks == null || (Array.isArray(call.checks) && call.checks.every((check) =>
      check != null && typeof check.key === "string" && typeof check.label === "string" && typeof check.pass === "boolean")));
}

function readSignalCallsFile(): SignalCall[] {
  try {
    const seen = new Set<string>();
    const calls: SignalCall[] = [];
    for (const line of readFileSync(FILE, "utf8").split(/\r?\n/)) {
      if (!line.trim()) continue;
      const parsed: unknown = JSON.parse(line);
      // A repeat line from a concurrent write is harmless: the first entry for an id wins.
      if (!isCall(parsed) || seen.has(parsed.id)) continue;
      seen.add(parsed.id);
      calls.push(parsed);
    }
    return calls.sort((a, b) => b.calledAt - a.calledAt);
  } catch {
    return [];
  }
}

export function readSignalCalls(): SignalCall[] {
  return readSignalCallsFile();
}

export async function readSignalCallsFromDb(db?: SignalCallDb, limit = MAX_CALLS): Promise<SignalCall[]> {
  if (!db) return readSignalCallsFile();
  try {
    const result = await db.query<{ payload: unknown }>(
      `SELECT payload FROM signal_calls ORDER BY called_at DESC, id DESC LIMIT $1`,
      [Math.max(1, Math.min(limit, MAX_CALLS))],
    );
    const seen = new Set<string>();
    const calls: SignalCall[] = [];
    for (const row of result.rows) {
      const payload = row.payload;
      if (!isCall(payload) || seen.has(payload.id)) continue;
      seen.add(payload.id);
      calls.push(payload);
    }
    return calls;
  } catch (error) {
    console.error("[signal-calls] db read failed, using file fallback:", error instanceof Error ? error.message : error);
    return readSignalCallsFile();
  }
}

function backupCalls(day: string): void {
  try {
    mkdirSync(BACKUPS, { recursive: true });
    copyFileSync(FILE, join(BACKUPS, `signal-calls-${day}.jsonl`));
    const dated = readdirSync(BACKUPS).filter((name) => /^signal-calls-\d{4}-\d{2}-\d{2}\.jsonl$/.test(name)).sort();
    for (const old of dated.slice(0, Math.max(0, dated.length - KEEP_BACKUPS))) unlinkSync(join(BACKUPS, old));
  } catch (error) {
    console.error("[signal-calls] backup failed:", error instanceof Error ? error.message : error);
  }
}

function appendCallsToFile(calls: ReadonlyArray<SignalCall>, now: number): number {
  const existingIds = new Set(readSignalCallsFile().map((call) => call.id));
  const additions: SignalCall[] = [];
  for (const call of calls) {
    if (!call || existingIds.has(call.id)) continue;
    existingIds.add(call.id);
    additions.push(call);
  }
  if (additions.length === 0) return 0;
  mkdirSync(DIR, { recursive: true });
  for (const call of additions) appendFileSync(FILE, `${JSON.stringify(call)}\n`, "utf8");
  backupCalls(istDateKey(now));
  return additions.length;
}

export async function recordSignalCalls(calls: ReadonlyArray<SignalCall>, now = Date.now(), db?: SignalCallDb): Promise<{ added: number; total: number }> {
  try {
    if (db) {
      let added = 0;
      for (const call of calls) {
        if (!call) continue;
        const result = await db.query(
          `INSERT INTO signal_calls (id, symbol, session_date, surface, called_at, payload)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb)
           ON CONFLICT (id) DO NOTHING`,
          [call.id, call.symbol, call.sessionDate, call.surface, new Date(call.calledAt).toISOString(), JSON.stringify(call)],
        );
        added += result.rowCount ?? 0;
      }
      const total = await db.query<{ count: string }>("SELECT COUNT(*)::text AS count FROM signal_calls");
      return { added, total: Number(total.rows[0]?.count ?? 0) };
    }
    const existingIds = new Set(readSignalCallsFile().map((call) => call.id));
    const added = appendCallsToFile(calls, now);
    return { added, total: existingIds.size + added };
  } catch (error) {
    console.error("[signal-calls] could not save calls:", error instanceof Error ? error.message : error);
    return { added: 0, total: 0 };
  }
}

/** Daily bars are read from the same shared history files the email track record uses. */
export function loadDailyBars(symbol: string): Bar[] {
  try {
    const rows = (JSON.parse(readFileSync(join(HISTORY, `${encodeURIComponent(symbol)}.json`), "utf8")) as { c: number[][] }).c;
    return rows.map((row) => ({
      date: new Date(row[0] + 19_800_000).toISOString().slice(0, 10),
      open: row[1],
      high: row[2],
      low: row[3],
      close: row[4],
    }));
  } catch {
    return [];
  }
}

function toRadarEntry(call: SignalCall): RadarEntry {
  return {
    id: call.id,
    symbol: call.symbol,
    name: call.name,
    sector: null,
    list: call.surface === "email" ? "top-picks" : "buy-list",
    tag: call.surface === "email" ? call.statusLabel.toLowerCase().replace(/\s+/g, "-") : call.surface === "qualifies" ? "qualifies" : "research",
    price: call.price,
    rs: call.rs,
    buy: call.buy,
    stop: call.stop,
    target1: call.target1,
    target2: call.target2,
    rank: 1,
    firstDay: call.sessionDate,
    firstAt: call.calledAt,
    email: call.start === "same-session" ? "pre-open" : "hourly",
    breadth50: call.breadth50,
    lastDay: call.sessionDate,
    mentions: 1,
  };
}

export function exitLabelFor(score: Score, call?: Pick<SignalCall, "surface" | "stop">): string {
  const hasPlan = call?.stop != null;
  if (score.state === "stopped") {
    return hasPlan
      ? `Rule exit · stop${score.exitDay ? ` ${score.exitDay}` : ""}`
      : `Reference rule exit · 12% stop${score.exitDay ? ` ${score.exitDay}` : ""}`;
  }
  if (score.state === "exited") {
    return `${hasPlan ? "Rule exit" : "Reference rule exit"} · below 50 DMA${score.exitDay ? ` ${score.exitDay}` : ""}`;
  }
  if (score.state === "open") return "Open call";
  if (score.state === "too-new") return "Awaiting a finished session";
  return "Outcome unavailable";
}

export function callHistoryFor(
  symbol: string,
  calls: ReadonlyArray<SignalCall>,
  barsFor: (symbol: string) => ReadonlyArray<Bar>,
  nifty: ReadonlyArray<Bar>,
): CallHistoryRow[] {
  return calls
    .filter((call) => call.symbol === symbol)
    .map((call) => {
      const score = scoreEntry(toRadarEntry(call), barsFor(call.symbol), nifty);
      return { call, score, exitLabel: exitLabelFor(score, call) };
    })
    .sort((a, b) => b.call.calledAt - a.call.calledAt);
}

/** Newest calls first, at most one row per saved call. */
export function recentCallHistory(
  calls: ReadonlyArray<SignalCall>,
  limit: number,
  barsFor: (symbol: string) => ReadonlyArray<Bar>,
  nifty: ReadonlyArray<Bar>,
): CallHistoryRow[] {
  const bySymbol = new Map<string, SignalCall[]>();
  for (const call of calls) {
    const list = bySymbol.get(call.symbol) ?? [];
    list.push(call);
    bySymbol.set(call.symbol, list);
  }
  const rows: CallHistoryRow[] = [];
  for (const [symbol, list] of bySymbol) rows.push(...callHistoryFor(symbol, list, barsFor, nifty));
  return rows
    .sort((a, b) => b.call.calledAt - a.call.calledAt)
    .slice(0, Math.max(1, Math.min(limit, 50)));
}
