import type { Candle } from "@/lib/market/types";
import { inStage2Trend, measureStage2Base } from "./stage2Bases.ts";

/**
 * Positives and negatives for one stock: plain facts read from its daily candles (and its RS rating when known), each graded
 * Excellent / Good / Weak / Poor, grouped Trend, Strength, Demand and Risk. A fact that sits in the middle is neutral and
 * is left out of both lists. The tilt is the graded weight of the positives against the negatives, from -100 (all
 * negative) to +100 (all positive).
 *
 * This is a description of the chart, not a forecast: every grade is a fixed threshold, written next to the value it
 * grades. It is not a buy or sell signal and not investment advice.
 */
export type Grade = 2 | 1 | 0 | -1 | -2;
export type ProsConsGroup = "Trend" | "Strength" | "Demand" | "Risk";
export const GROUPS: ReadonlyArray<ProsConsGroup> = ["Trend", "Strength", "Demand", "Risk"];
export const GRADE_LABEL: Record<Exclude<Grade, 0>, string> = { 2: "Excellent", 1: "Good", "-1": "Weak", "-2": "Poor" };
export const GRADE_TEXT: Record<Grade, string> = { 2: "Excellent", 1: "Good", 0: "Neutral", "-1": "Weak", "-2": "Poor" };

export interface ProsConsItem {
  id: string;
  group: ProsConsGroup;
  name: string;
  /** The measured value, short ("+18.2% above"). */
  value: string;
  grade: Grade;
  /** One sentence: what the value means for this stock. */
  comment: string;
}

export interface ProsConsResult {
  positives: ProsConsItem[];
  negatives: ProsConsItem[];
  neutral: ProsConsItem[];
  /** -100 to +100. */
  tilt: number;
  verdict: string;
  /** Sessions of history the rules read. */
  sessions: number;
}

export const MIN_SESSIONS = 60;

const pct = (v: number, d = 1) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(d)}%`;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

function sma(c: ReadonlyArray<Candle>, end: number, n: number): number | null {
  if (end - n + 1 < 0) return null;
  let s = 0;
  for (let k = end - n + 1; k <= end; k++) s += c[k].close;
  return s / n;
}

function atrPercent(c: ReadonlyArray<Candle>, end: number, n: number): number | null {
  if (end - n < 0) return null;
  let s = 0;
  for (let k = end - n + 1; k <= end; k++) {
    s += Math.max(c[k].high - c[k].low, Math.abs(c[k].high - c[k - 1].close), Math.abs(c[k].low - c[k - 1].close));
  }
  return (s / n / c[end].close) * 100;
}

/** Grade by thresholds: `bands` are ascending upper limits for grades [-2, -1, 0, 1], anything above is 2. */
function byBands(value: number, bands: [number, number, number, number]): Grade {
  return value < bands[0] ? -2 : value < bands[1] ? -1 : value < bands[2] ? 0 : value < bands[3] ? 1 : 2;
}
/** Same, where a lower value is better. */
function byBandsLow(value: number, bands: [number, number, number, number]): Grade {
  return value > bands[0] ? -2 : value > bands[1] ? -1 : value > bands[2] ? 0 : value > bands[3] ? 1 : 2;
}

export function verdictFor(tilt: number): string {
  return tilt >= 35 ? "The positives clearly outweigh the negatives"
    : tilt >= 12 ? "Leans positive, with some real negatives"
    : tilt > -12 ? "Positives and negatives roughly balance"
    : tilt > -35 ? "Leans negative"
    : "The negatives clearly outweigh the positives";
}

export interface ProsConsInput {
  /** Completed daily sessions, oldest first. */
  candles: ReadonlyArray<Candle>;
  /** RS rating 1-99 from the scan, when the stock is rated. */
  rs?: number | null;
}

export function prosAndCons({ candles, rs = null }: ProsConsInput): ProsConsResult | null {
  const n = candles.length;
  if (n < MIN_SESSIONS) return null;
  const i = n - 1;
  const last = candles[i];
  const price = last.close;
  const items: ProsConsItem[] = [];
  const add = (id: string, group: ProsConsGroup, name: string, value: string, grade: Grade, comment: string) =>
    items.push({ id, group, name, value, grade, comment });

  const ma20 = sma(candles, i, 20);
  const ma50 = sma(candles, i, 50);
  const ma200 = sma(candles, i, 200);
  const ma200Before = sma(candles, i - 20, 200);

  // ---- Trend ----
  if (ma200 != null) {
    const d = (price / ma200 - 1) * 100;
    add("above200", "Trend", "Against the 200-day average", `${pct(d)} ${d >= 0 ? "above" : "below"}`,
      d < -10 ? -2 : d < 0 ? -1 : d < 10 ? 1 : d < 40 ? 2 : 0,
      d < 0 ? "Trading under its long-term average: the long trend is not up." : d > 40 ? "Far above its long-term average: the trend is up but stretched." : "Above its long-term average: the long trend is up.");
  }
  if (ma50 != null) {
    const d = (price / ma50 - 1) * 100;
    add("above50", "Trend", "Against the 50-day average", `${pct(d)} ${d >= 0 ? "above" : "below"}`,
      d < -8 ? -2 : d < 0 ? -1 : d < 15 ? 1 : 0, d < 0 ? "Under its medium-term average: sellers have the upper hand." : "Above its medium-term average.");
  }
  if (ma50 != null && ma200 != null) {
    const up = ma50 > ma200;
    add("order", "Trend", "50-day against 200-day average", up ? "50-day above" : "50-day below", up ? 1 : -1,
      up ? "The medium-term average is above the long-term one: the usual order of an uptrend." : "The medium-term average is under the long-term one: a downtrend order.");
  }
  if (ma200 != null && ma200Before != null) {
    const slope = (ma200 / ma200Before - 1) * 100;
    add("slope200", "Trend", "Direction of the 200-day average", `${pct(slope, 2)} in 20 sessions`, slope > 0.5 ? 2 : slope > 0 ? 1 : slope > -0.5 ? -1 : -2,
      slope > 0 ? "The long-term average is rising." : "The long-term average is falling.");
  }
  const stage2 = inStage2Trend(candles);
  if (ma200 != null) {
    add("stage2", "Trend", "Stage analysis", stage2 ? "Stage 2 uptrend" : "Not Stage 2", stage2 ? 2 : price < ma200 && ma50 != null && ma50 < ma200 ? -2 : -1,
      stage2 ? "Price above a 50-day that is above a rising 200-day: the trend stage the setups look for." : "Not in a Stage 2 uptrend: the setups in this app do not apply.");
  }
  if (ma20 != null) {
    const above = [8, 20, 50, 200].filter((len) => { const m = sma(candles, i, len); return m != null && price > m; }).length;
    add("stack", "Trend", "Above the 8, 20, 50 and 200-day averages", `${above} of 4`, above === 4 ? 2 : above === 3 ? 1 : above === 2 ? 0 : above === 1 ? -1 : -2,
      above === 4 ? "Above every average: short and long trends agree." : above <= 1 ? "Under most averages: the trend is down on several timeframes." : "Mixed: some timeframes up, some not.");
  }

  // ---- Strength ----
  const ret = (len: number) => (i - len >= 0 ? (price / candles[i - len].close - 1) * 100 : null);
  const r21 = ret(21), r63 = ret(63), r126 = ret(126), r252 = ret(252);
  if (r63 != null) add("ret63", "Strength", "Return over 3 months", pct(r63), byBands(r63, [-10, 0, 10, 30]), r63 > 30 ? "A strong quarter." : r63 < 0 ? "Lower than three months ago." : "A modest gain over the quarter.");
  if (r126 != null) add("ret126", "Strength", "Return over 6 months", pct(r126), byBands(r126, [-15, 0, 15, 50]), r126 < 0 ? "Lower than six months ago." : r126 > 50 ? "A large six-month gain." : "A steady six-month gain.");
  if (r252 != null) add("ret252", "Strength", "Return over 1 year", pct(r252), byBands(r252, [-15, 0, 20, 60]), r252 < 0 ? "Lower than a year ago." : "Higher than a year ago.");
  if (r21 != null) add("ret21", "Strength", "Return over 1 month", pct(r21), Math.min(1, byBands(r21, [-8, -2, 5, 15])) as Grade, r21 < -2 ? "Slipping over the last month." : r21 > 15 ? "A sharp month: good, but check it is not stretched. The grade stops at Good for that reason." : "Little changed over the last month.");
  if (rs != null) add("rs", "Strength", "Relative strength rating", `${Math.round(rs)} of 99`, byBands(rs, [30, 50, 70, 85]),
    rs >= 85 ? "Among the strongest stocks against the market." : rs < 50 ? "Behind most stocks." : "Around or a little ahead of the market.");
  const lookback = candles.slice(Math.max(0, n - 252));
  const high52 = Math.max(...lookback.map((c) => c.high));
  const low52 = Math.min(...lookback.map((c) => c.low));
  const fromHigh = (1 - price / high52) * 100;
  add("fromHigh", "Strength", "Distance from the 52-week high", `${fromHigh.toFixed(1)}% below`, byBandsLow(fromHigh, [35, 20, 10, 3]),
    fromHigh <= 3 ? "At or near its high: leaders sit here." : fromHigh > 35 ? "Far below its high: a long way to recover." : "Below its high with room to run, or room to fall.");
  const aboveLow = (price / low52 - 1) * 100;
  add("aboveLow", "Strength", "Distance above the 52-week low", pct(aboveLow, 0), byBands(aboveLow, [15, 30, 60, 100]),
    aboveLow < 30 ? "Close to its yearly low." : "Well off its yearly low.");

  // ---- Demand ----
  const volWindow = candles.slice(Math.max(0, i - 50), i);
  const avgVol = volWindow.length ? mean(volWindow.map((c) => c.volume)) : 0;
  if (avgVol > 0) {
    const ratio = last.volume / avgVol;
    const up = last.close >= candles[i - 1].close;
    add("volume", "Demand", "Today's volume against normal", `${ratio.toFixed(1)}x the 50-day average`,
      ratio >= 1.5 ? (up ? 2 : -2) : ratio >= 1.1 ? (up ? 1 : -1) : 0,
      ratio >= 1.1 ? (up ? "Heavier than normal on a rising day: buyers were active." : "Heavier than normal on a falling day: sellers were active.") : "Normal volume.");
    let acc = 0;
    let dist = 0;
    for (let k = Math.max(1, i - 19); k <= i; k++) {
      if (candles[k].volume > avgVol) {
        if (candles[k].close > candles[k - 1].close) acc++;
        else if (candles[k].close < candles[k - 1].close) dist++;
      }
    }
    const net = acc - dist;
    add("accumulation", "Demand", "Heavy-volume days in the last 20", `${acc} up, ${dist} down`, net >= 4 ? 2 : net >= 2 ? 1 : net <= -4 ? -2 : net <= -2 ? -1 : 0,
      net >= 2 ? "More heavy-volume rising days than falling: accumulation." : net <= -2 ? "More heavy-volume falling days than rising: distribution." : "Heavy-volume days are balanced.");
  }
  const tvWindow = candles.slice(Math.max(0, i - 49)).map((c) => (c.close * c.volume) / 1e7).sort((a, b) => a - b);
  if (tvWindow.length >= 20) {
    const med = tvWindow[Math.floor(tvWindow.length / 2)];
    add("liquidity", "Demand", "Traded value a day (median)", `₹${med >= 10 ? med.toFixed(0) : med.toFixed(1)} crore`, byBands(med, [1, 5, 25, 100]),
      med < 5 ? "Thin: orders can move the price and exits can be hard." : med >= 25 ? "Easy to trade in size." : "Tradeable in modest size.");
  }

  // ---- Risk ----
  if (ma50 != null) {
    const d = (price / ma50 - 1) * 100;
    add("extension", "Risk", "Stretch above the 50-day average", pct(d), byBandsLow(d, [30, 20, 12, 4]),
      d > 20 ? "Run well ahead of its average: a pullback is common after this." : d < 0 ? "Not stretched." : "Close to its average: not stretched.");
  }
  const atr = atrPercent(candles, i, 14);
  if (atr != null) add("atr", "Risk", "Daily range (14-day average)", `${atr.toFixed(1)}% of price`, byBandsLow(atr, [6, 4.5, 3, 2]),
    atr > 4.5 ? "Swings widely day to day: stops must be wide, positions small." : atr < 2 ? "Calm: tight stops are workable." : "An ordinary daily range.");
  const atrLong = atrPercent(candles, i, Math.min(50, i - 1));
  const atrShort = atrPercent(candles, i, 7);
  if (atrLong != null && atrShort != null && atrLong > 0) {
    const r = atrShort / atrLong;
    add("contraction", "Risk", "Recent range against the 50-day range", `${(r * 100).toFixed(0)}%`, r < 0.65 ? 2 : r < 0.85 ? 1 : r > 1.5 ? -1 : 0,
      r < 0.85 ? "Price has tightened: a quiet stretch often comes before a move." : r > 1.5 ? "Ranges are widening: the stock is getting noisier." : "Range is about normal.");
  }
  let peak = -Infinity;
  let worst = 0;
  for (const c of lookback) { peak = Math.max(peak, c.high); worst = Math.max(worst, (1 - c.low / peak) * 100); }
  add("drawdown", "Risk", "Deepest fall in the last year", `−${worst.toFixed(0)}% from a high`, byBandsLow(worst, [60, 45, 30, 18]),
    worst > 45 ? "Fell by half or more at some point this year: a risky holding." : worst < 18 ? "Never fell far from a high this year." : "A normal-sized pullback this year.");
  const high40 = Math.max(...candles.slice(Math.max(0, n - 40)).map((c) => c.high));
  const pullback = (1 - price / high40) * 100;
  add("pullback", "Risk", "Pullback from the 40-day high", `${pullback.toFixed(1)}% below`, pullback > 20 ? -2 : pullback > 12 ? -1 : pullback > 6 ? 0 : 1,
    pullback > 12 ? "Well off its recent high." : pullback <= 6 ? "Holding near its recent high." : "A mild pullback.");

  // ---- Base (a Stage 2 stock only) ----
  const base = measureStage2Base(candles);
  if (base) {
    if (base.kind === "breakout") {
      add("base", "Risk", "Base breakout", `${base.lengthSessions}-session base, ${base.volumeRatio.toFixed(1)}x volume`, base.quality ? 2 : 1,
        base.quality ? "Closed above a long base on heavy volume: a confirmed breakout." : "Closed above a long base, but on light volume: not yet confirmed.");
    } else {
      add("base", "Risk", "Forming base", `${base.toHighPercent.toFixed(1)}% under its base high, ${base.depthPercent.toFixed(0)}% deep`,
        base.toHighPercent <= 3 && base.depthPercent <= 35 ? 1 : base.depthPercent > 35 ? -1 : 0,
        base.depthPercent > 35 ? "A deep base: loose and harder to trust." : "A base in a Stage 2 uptrend: a breakout above its high would be the signal.");
    }
  }

  const positives = items.filter((x) => x.grade > 0).sort((a, b) => b.grade - a.grade);
  const negatives = items.filter((x) => x.grade < 0).sort((a, b) => a.grade - b.grade);
  const neutral = items.filter((x) => x.grade === 0);
  const pos = positives.reduce((s, x) => s + x.grade, 0);
  const neg = negatives.reduce((s, x) => s + Math.abs(x.grade), 0);
  const tilt = pos + neg === 0 ? 0 : Math.round(((pos - neg) / (pos + neg)) * 100);
  return { positives, negatives, neutral, tilt, verdict: verdictFor(tilt), sessions: n };
}

export interface ProsConsChange {
  id: string;
  name: string;
  group: ProsConsGroup;
  from: Grade;
  to: Grade;
  direction: "gained" | "lost";
}

export interface ProsConsChanges {
  gained: ProsConsChange[];
  lost: ProsConsChange[];
  tilt: number;
  tiltBefore: number;
  sessions: number;
}

/**
 * Which fixed rules changed grade between the last two completed closes, and the tilt on each close.
 * `rsBefore` is optional: when it is absent, the RS rule is skipped rather than pretending yesterday's RS was neutral.
 * Like prosAndCons, this describes the chart — it is not a signal.
 */
export function prosConsChanges({ candles, rs = null, rsBefore = null }: ProsConsInput & { rsBefore?: number | null }): ProsConsChanges | null {
  const now = prosAndCons({ candles, rs });
  const before = prosAndCons({ candles: candles.slice(0, -1), rs: rsBefore });
  if (!now || !before) return null;

  const previous = new Map([...before.positives, ...before.negatives, ...before.neutral].map((x) => [x.id, x]));
  const current = new Map([...now.positives, ...now.negatives, ...now.neutral].map((x) => [x.id, x]));
  const gained: ProsConsChange[] = [];
  const lost: ProsConsChange[] = [];
  for (const [id, item] of current) {
    if (id === "rs" && rsBefore == null) continue;
    const old = previous.get(id);
    if (!old || old.grade === item.grade) continue;
    const change: ProsConsChange = {
      id, name: item.name, group: item.group, from: old.grade, to: item.grade,
      direction: item.grade > old.grade ? "gained" : "lost",
    };
    (change.direction === "gained" ? gained : lost).push(change);
  }
  gained.sort((a, b) => (b.to - b.from) - (a.to - a.from) || a.name.localeCompare(b.name));
  lost.sort((a, b) => (a.to - a.from) - (b.to - b.from) || a.name.localeCompare(b.name));
  return { gained, lost, tilt: now.tilt, tiltBefore: before.tilt, sessions: now.sessions };
}

/** The compact result a list row carries: how many positives and negatives, and the tilt. The rule-by-rule list stays in the drawer. */
export interface PnCounts { p: number; n: number; tilt: number }

/** Same rules as `prosAndCons`, reduced to counts for a list row; null when there is too little history. */
export function pnCounts(input: ProsConsInput): PnCounts | null {
  const r = prosAndCons(input);
  return r ? { p: r.positives.length, n: r.negatives.length, tilt: r.tilt } : null;
}


