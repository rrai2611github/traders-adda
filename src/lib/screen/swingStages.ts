import type { Candle } from "@/lib/market/types";
import { istDateKey } from "@/lib/market/marketHours";

export type SwingStage = 1 | 2 | 3 | 4;

export interface SwingStageRow {
  symbol: string;
  name: string;
  stage: SwingStage;
  stageName: "Basing" | "Advancing" | "Topping" | "Declining";
  weeksInStage: number;
  close: number;
  changePercent: number | null;
  ma30: number;
  maSlopePct: number;
  priceVsMaPct: number;
  rsMansfield: number | null;
  volumeRatio: number | null;
  pivot: number | null;
  pivotDistPct: number | null;
  nearPivot: boolean;
  extended: boolean;
  breakoutVolume: boolean;
  baseWeeks: number | null;
  note: string;
}

export interface SwingStagesPayload {
  updatedAt: number;
  sessionDateKey: string;
  source: { id: string; label: string; isRealtime: boolean };
  benchmark: string;
  scanned: number;
  rows: SwingStageRow[];
  unavailable: string[];
  dataQuality?: import("@/lib/market/historyQuality").SnapshotDataQuality;
  refreshFailure?: import("@/lib/market/historyQuality").RefreshFailure;
}

export const SWING_STAGE_RULES = {
  maLen: 30,
  slopeLen: 4,
  flatPct: 0.75,
  minBaseWeeks: 6,
  confirmWeeks: 2,
  topWeeks: 4,
  boxLen: 13,
  volMult: 2,
  volLen: 10,
  nearPct: 5,
  buyZonePct: 5,
  rsLen: 52,
} as const;

const R = SWING_STAGE_RULES;

function sma(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function aggregateWeekly(candles: Candle[]): Candle[] {
  const weeks: Candle[] = [];
  let key: number | null = null;
  for (const c of candles) {
    const day = Math.floor((c.t + 19_800_000) / 86_400_000);
    const weekKey = Math.floor((day + 3) / 7);
    if (key !== weekKey || weeks.length === 0) {
      weeks.push({ ...c });
      key = weekKey;
      continue;
    }
    const w = weeks[weeks.length - 1];
    w.high = Math.max(w.high, c.high);
    w.low = Math.min(w.low, c.low);
    w.close = c.close;
    w.volume += c.volume;
    w.t = c.t;
  }
  return weeks;
}

function highest(values: number[], end: number, len: number): number {
  let m = -Infinity;
  for (let i = Math.max(0, end - len + 1); i <= end; i++) m = Math.max(m, values[i]);
  return m;
}
function lowest(values: number[], end: number, len: number): number {
  let m = Infinity;
  for (let i = Math.max(0, end - len + 1); i <= end; i++) m = Math.min(m, values[i]);
  return m;
}

export function swingStageName(stage: SwingStage): SwingStageRow["stageName"] {
  return stage === 1 ? "Basing" : stage === 2 ? "Advancing" : stage === 3 ? "Topping" : "Declining";
}

export interface SwingStageMeasure {
  stage: SwingStage;
  weeksInStage: number;
  ma: number;
  slopePct: number;
  priceVsMaPct: number;
  volumeRatio: number | null;
  breakoutVolume: boolean;
  pivot: number | null;
  pivotDistPct: number | null;
  nearPivot: boolean;
  extended: boolean;
  baseWeeks: number | null;
  note: string;
}

export function measureSwingStage(weekly: Candle[]): SwingStageMeasure | null {
  if (weekly.length < R.maLen + R.slopeLen + 5) return null;
  const closes = weekly.map((c) => c.close);
  const highs = weekly.map((c) => c.high);
  const lows = weekly.map((c) => c.low);
  const vols = weekly.map((c) => c.volume);
  const maArr = sma(closes, R.maLen);
  const volAvgArr = sma(vols, R.volLen);

  let stage: number = 0;
  let pending: number = 0;
  let pendCount = 0;
  let stageStart = 0;
  let belowCnt = 0;
  let aboveCnt = 0;
  let lastVolBO = false;
  let lastBD = false;
  let baseHigh: number | null = null;
  let baseLow: number | null = null;
  let baseStart = -1;
  let baseWeeks: number | null = null;
  let lastPivot: number | null = null;

  for (let i = R.maLen + R.slopeLen; i < weekly.length; i++) {
    const ma = maArr[i];
    const maPrev = maArr[i - R.slopeLen];
    if (ma == null || maPrev == null || maPrev === 0) continue;
    const slopePct = ((ma - maPrev) / maPrev) * 100;
    const rising = slopePct > R.flatPct;
    const falling = slopePct < -R.flatPct;
    const above = closes[i] > ma;
    aboveCnt = above ? aboveCnt + 1 : 0;
    belowCnt = above ? 0 : belowCnt + 1;

    const prevStage = stage;
    const barsInPrev = i - stageStart;
    const lenPrev = Math.max(1, Math.min(barsInPrev, R.boxLen));
    const boxHiPrev = highest(highs, i - 1, lenPrev);
    const boxLoPrev = lowest(lows, i - 1, lenPrev);
    const volAvg = volAvgArr[i - 1] ?? null;
    const volBreakout = prevStage === 1 && barsInPrev >= R.minBaseWeeks && closes[i] > boxHiPrev && above && volAvg != null && vols[i] >= R.volMult * volAvg && slopePct > -R.flatPct;
    const breakdown = prevStage === 3 && barsInPrev >= R.minBaseWeeks && closes[i] < boxLoPrev && !above;

    if (stage === 1 || stage === 2 || stage === 0) {
      const look = Math.min(i, 52);
      const hh = highest(highs, i - 1, look);
      let hhIdx = i - 1;
      for (let k = i - 1; k >= Math.max(0, i - look); k--) { if (highs[k] === hh) { hhIdx = k; break; } }
      const ll = lowest(lows, i, i - hhIdx + 1);
      baseHigh = hh; baseLow = ll; baseStart = hhIdx; baseWeeks = i - hhIdx;
    }

    let raw: number = stage;
    if (above && rising) raw = 2;
    else if (!above && falling) raw = 4;
    else if (stage === 2) raw = belowCnt >= R.topWeeks ? 3 : 2;
    else if (stage === 4) raw = aboveCnt >= R.topWeeks ? 1 : 4;
    else if (stage === 3 || stage === 1) raw = stage;
    else raw = above ? 3 : 1;

    let changed = false;
    if (stage === 0) { if (raw !== 0) { stage = raw; changed = true; } }
    else if (volBreakout) { stage = 2; changed = true; lastPivot = boxHiPrev; }
    else if (breakdown) { stage = 4; changed = true; lastBD = true; }
    else if (raw !== stage && (raw === 3 || raw === 1) && (stage === 2 || stage === 4)) { stage = raw; changed = true; }
    else if (raw !== stage) {
      if (raw === pending) pendCount += 1; else { pending = raw; pendCount = 1; }
      if (pendCount >= R.confirmWeeks) { stage = raw; changed = true; }
    } else { pending = 0; pendCount = 0; }

    if (changed) {
      stageStart = i;
      pending = 0; pendCount = 0;
      lastVolBO = stage === 2 && volBreakout;
      if (stage === 4) lastBD = true;
      if (stage === 2 && volBreakout) lastPivot = boxHiPrev;
    }

    if (i === weekly.length - 1) {
      const maNow = maArr[i];
      if (maNow == null) return null;
      if (stage < 1 || stage > 4) return null;
      const finalStage = stage as SwingStage;
      const maSlopePrev = maArr[i - R.slopeLen] ?? maNow;
      const slopeNow = maSlopePrev !== 0 ? ((maNow - maSlopePrev) / maSlopePrev) * 100 : 0;
      const close = closes[i];
      const volAvgNow = volAvgArr[i] ?? null;
      const volumeRatio = volAvgNow && volAvgNow > 0 ? vols[i] / volAvgNow : null;
      const pivot = (stage === 1 || stage === 2) ? (baseHigh ?? lastPivot) : lastPivot;
      const pivotDistPct = pivot && pivot > 0 ? ((close / pivot) - 1) * 100 : null;
      const nearPivot = pivotDistPct != null && pivotDistPct < 0 && pivotDistPct >= -R.nearPct;
      const extended = pivotDistPct != null && pivotDistPct > R.buyZonePct;
      const noteParts: string[] = [];
      if (stage === 2) noteParts.push(above ? "Price above rising MA" : "Rising MA trend");
      if (stage === 1) noteParts.push("Basing near MA");
      if (stage === 3) noteParts.push("Topping / flattening");
      if (stage === 4) noteParts.push("Below falling MA");
      if (lastVolBO && i - stageStart <= 2) noteParts.push("Volume breakout");
      if (nearPivot) noteParts.push("Near pivot");
      if (extended) noteParts.push("Extended above pivot");
      if (lastBD && stage === 4 && i - stageStart <= 2) noteParts.push("Breakdown");
      return {
        stage: stage as SwingStage,
        weeksInStage: weekly.length - stageStart,
        ma: maNow,
        slopePct: slopeNow,
        priceVsMaPct: ((close / maNow) - 1) * 100,
        volumeRatio,
        breakoutVolume: !!(volumeRatio != null && volumeRatio >= R.volMult),
        pivot,
        pivotDistPct,
        nearPivot,
        extended,
        baseWeeks: baseWeeks != null && baseWeeks > 0 ? baseWeeks : null,
        note: noteParts.join(" · ") || swingStageName(stage as SwingStage),
      };
    }
  }
  return null;
}

export function mansfieldRs(series: Candle[], bench: Candle[]): number | null {
  if (series.length < R.rsLen + 10 || bench.length < R.rsLen + 10) return null;
  const benchByDay = new Map(bench.map((c) => [istDateKey(c.t), c.close]));
  const aligned: Array<{ t: number; rs: number }> = [];
  for (const c of series) {
    const b = benchByDay.get(istDateKey(c.t));
    if (b && b > 0) aligned.push({ t: c.t, rs: c.close / b });
  }
  const weekly = aggregateWeekly(aligned.map((x) => ({ t: x.t, open: x.rs, high: x.rs, low: x.rs, close: x.rs, volume: 0 })));
  if (weekly.length < R.rsLen) return null;
  const closes = weekly.map((w) => w.close);
  const ma = sma(closes, R.rsLen);
  const last = ma[ma.length - 1];
  const lastRs = closes[closes.length - 1];
  if (last == null || last === 0) return null;
  return ((lastRs / last) - 1) * 100;
}

export function toSwingStageRow(symbol: string, name: string, close: number, changePercent: number | null, daily: Candle[], benchmarkDaily: Candle[]): SwingStageRow | null {
  const weekly = aggregateWeekly(daily);
  const m = measureSwingStage(weekly);
  if (!m) return null;
  return {
    symbol, name,
    stage: m.stage,
    stageName: swingStageName(m.stage),
    weeksInStage: m.weeksInStage,
    close,
    changePercent,
    ma30: m.ma,
    maSlopePct: m.slopePct,
    priceVsMaPct: m.priceVsMaPct,
    rsMansfield: mansfieldRs(daily, benchmarkDaily),
    volumeRatio: m.volumeRatio,
    pivot: m.pivot,
    pivotDistPct: m.pivotDistPct,
    nearPivot: m.nearPivot,
    extended: m.extended,
    breakoutVolume: m.breakoutVolume,
    baseWeeks: m.baseWeeks,
    note: m.note,
  };
}
