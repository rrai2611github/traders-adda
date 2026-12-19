import type { Candle, Instrument } from "../market/types.ts";
import { istDateKey } from "../market/marketHours.ts";
import { macroSector, UNCLASSIFIED } from "../industry.ts";
import { LIQUIDITY_FLOOR } from "./liquidityFloor.ts";
import { MIN_SECTOR_MEMBERS } from "./commandCenter.ts";

export const SECTOR_ROTATION_PERIODS = {
  "1w": 5,
  "1m": 21,
  "3m": 63,
} as const;

export type SectorRotationPeriod = keyof typeof SECTOR_ROTATION_PERIODS;
export type SectorRotationTrend = "improving" | "weakening" | "steady";

export interface SectorRotationBreadth {
  above: number;
  covered: number;
  total: number;
  percent: number | null;
}

export interface SectorRelativeReturn {
  /** Median constituent return minus the Nifty 50 return, in percentage points. */
  excessPercent: number | null;
  covered: number;
  total: number;
}

export interface SectorRotationRow {
  sector: string;
  members: number;
  returns: Record<SectorRotationPeriod, SectorRelativeReturn>;
  breadth: Record<"20" | "50" | "200", SectorRotationBreadth>;
  weeklyMomentum: {
    currentExcessPercent: number | null;
    previousExcessPercent: number | null;
    changePp: number | null;
    covered: number;
    total: number;
    trend: SectorRotationTrend | null;
  };
}

export interface SectorRotationResult {
  asOf: string | null;
  benchmarkReturns: Record<SectorRotationPeriod, number | null>;
  sectors: SectorRotationRow[];
}

export interface SectorRotationInput {
  equities: ReadonlyArray<Pick<Instrument, "symbol" | "sector" | "series" | "marketCapCr">>;
  histories: ReadonlyMap<string, ReadonlyArray<Candle>>;
  turnoverCr: ReadonlyMap<string, number>;
  benchmark: ReadonlyArray<Candle> | null;
  sessionDateKey: string;
  currentSessionIsLive: boolean;
}

interface PreparedStock {
  history: Map<string, number>;
}

const round = (value: number) => Math.round(value * 100) / 100;

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function closesBySession(
  candles: ReadonlyArray<Candle>,
  sessionDateKey: string,
  currentSessionIsLive: boolean,
): Map<string, number> {
  const closes = new Map<string, number>();
  for (const candle of candles) {
    const date = istDateKey(candle.t);
    if (date > sessionDateKey || (currentSessionIsLive && date === sessionDateKey)) continue;
    if (Number.isFinite(candle.close) && candle.close > 0) closes.set(date, candle.close);
  }
  return closes;
}

function returnFor(
  closes: ReadonlyMap<string, number>,
  sessions: ReadonlyArray<string>,
  period: number,
  endOffset = 0,
): number | null {
  const endIndex = sessions.length - 1 - endOffset;
  const startIndex = endIndex - period;
  if (startIndex < 0 || endIndex >= sessions.length) return null;
  const start = closes.get(sessions[startIndex]);
  const end = closes.get(sessions[endIndex]);
  if (start == null || end == null || !(start > 0) || !Number.isFinite(end)) return null;
  return ((end / start) - 1) * 100;
}

function relativeReturn(
  stocks: ReadonlyArray<PreparedStock>,
  sessions: ReadonlyArray<string>,
  benchmark: ReadonlyMap<string, number>,
  period: number,
  endOffset = 0,
): SectorRelativeReturn {
  const benchmarkReturn = returnFor(benchmark, sessions, period, endOffset);
  const stockReturns = stocks
    .map((stock) => returnFor(stock.history, sessions, period, endOffset))
    .filter((value): value is number => value != null);
  return {
    excessPercent: benchmarkReturn == null || stockReturns.length < MIN_SECTOR_MEMBERS
      ? null
      : round(median(stockReturns)! - benchmarkReturn),
    covered: stockReturns.length,
    total: stocks.length,
  };
}

function breadth(
  stocks: ReadonlyArray<PreparedStock>,
  sessions: ReadonlyArray<string>,
  window: number,
): SectorRotationBreadth {
  const windowSessions = sessions.slice(-window);
  let above = 0;
  let covered = 0;
  if (windowSessions.length === window) {
    for (const stock of stocks) {
      const closes = windowSessions.map((date) => stock.history.get(date));
      if (closes.some((close) => close == null || !Number.isFinite(close) || close <= 0)) continue;
      const values = closes as number[];
      const last = values[values.length - 1];
      const average = values.reduce((sum, close) => sum + close, 0) / window;
      covered += 1;
      if (last >= average) above += 1;
    }
  }
  return {
    above,
    covered,
    total: stocks.length,
    percent: covered ? round((above / covered) * 100) : null,
  };
}

function weeklyMomentum(
  stocks: ReadonlyArray<PreparedStock>,
  sessions: ReadonlyArray<string>,
  benchmark: ReadonlyMap<string, number>,
): SectorRotationRow["weeklyMomentum"] {
  const currentBenchmark = returnFor(benchmark, sessions, SECTOR_ROTATION_PERIODS["1w"]);
  const previousBenchmark = returnFor(benchmark, sessions, SECTOR_ROTATION_PERIODS["1w"], SECTOR_ROTATION_PERIODS["1w"]);
  const pairedReturns = stocks.flatMap((stock) => {
    const current = returnFor(stock.history, sessions, SECTOR_ROTATION_PERIODS["1w"]);
    const previous = returnFor(stock.history, sessions, SECTOR_ROTATION_PERIODS["1w"], SECTOR_ROTATION_PERIODS["1w"]);
    return current == null || previous == null ? [] : [{ current, previous }];
  });
  const currentExcess = currentBenchmark == null || pairedReturns.length < MIN_SECTOR_MEMBERS
    ? null
    : round(median(pairedReturns.map((item) => item.current))! - currentBenchmark);
  const previousExcess = previousBenchmark == null || pairedReturns.length < MIN_SECTOR_MEMBERS
    ? null
    : round(median(pairedReturns.map((item) => item.previous))! - previousBenchmark);
  const changePp = currentExcess == null || previousExcess == null ? null : round(currentExcess - previousExcess);
  return {
    currentExcessPercent: currentExcess,
    previousExcessPercent: previousExcess,
    changePp,
    covered: pairedReturns.length,
    total: stocks.length,
    trend: changePp == null ? null : changePp > 0 ? "improving" : changePp < 0 ? "weakening" : "steady",
  };
}

export function buildSectorRotation(input: SectorRotationInput): SectorRotationResult {
  const benchmark = input.benchmark
    ? closesBySession(input.benchmark, input.sessionDateKey, input.currentSessionIsLive)
    : new Map<string, number>();
  const sessions = [...benchmark.keys()].sort();
  const benchmarkReturns = Object.fromEntries(
    (Object.entries(SECTOR_ROTATION_PERIODS) as [SectorRotationPeriod, number][]).map(([period, length]) => [
      period,
      (() => {
        const value = returnFor(benchmark, sessions, length);
        return value == null ? null : round(value);
      })(),
    ]),
  ) as Record<SectorRotationPeriod, number | null>;
  const groups = new Map<string, PreparedStock[]>();

  for (const equity of input.equities) {
    if (equity.series !== "EQ") continue;
    if (equity.marketCapCr != null && equity.marketCapCr < LIQUIDITY_FLOOR.mcapCr) continue;
    const turnover = input.turnoverCr.get(equity.symbol);
    if (turnover == null || turnover < LIQUIDITY_FLOOR.turnoverCr) continue;
    const sector = macroSector(equity.sector);
    if (sector === UNCLASSIFIED) continue;
    const stock: PreparedStock = {
      history: closesBySession(input.histories.get(equity.symbol) ?? [], input.sessionDateKey, input.currentSessionIsLive),
    };
    const members = groups.get(sector) ?? [];
    members.push(stock);
    groups.set(sector, members);
  }

  const sectors = [...groups.entries()]
    .filter(([, members]) => members.length >= MIN_SECTOR_MEMBERS)
    .map(([sector, members]): SectorRotationRow => ({
      sector,
      members: members.length,
      returns: {
        "1w": relativeReturn(members, sessions, benchmark, SECTOR_ROTATION_PERIODS["1w"]),
        "1m": relativeReturn(members, sessions, benchmark, SECTOR_ROTATION_PERIODS["1m"]),
        "3m": relativeReturn(members, sessions, benchmark, SECTOR_ROTATION_PERIODS["3m"]),
      },
      breadth: {
        "20": breadth(members, sessions, 20),
        "50": breadth(members, sessions, 50),
        "200": breadth(members, sessions, 200),
      },
      weeklyMomentum: weeklyMomentum(members, sessions, benchmark),
    }))
    .sort((left, right) =>
      (right.returns["1m"].excessPercent ?? -Infinity) - (left.returns["1m"].excessPercent ?? -Infinity)
      || left.sector.localeCompare(right.sector));

  return {
    asOf: sessions.at(-1) ?? null,
    benchmarkReturns,
    sectors,
  };
}
