import { SETUP_BREADTH_MIN } from "./setupGate.ts";
import { LIQUIDITY_FLOOR, SCREEN_FLOOR } from "./liquidityFloor.ts";
import { READY_RULES } from "./readyToRun.ts";
import { STAGE2_BASE_RULES } from "./stage2Bases.ts";
import { MIN_RATED_SESSIONS } from "./unrated.ts";
import { MIN_SESSIONS as MIN_PROSCONS_SESSIONS } from "./prosCons.ts";
import { MAX_SCAN_AGE_MS, MAX_CLOSED_SCAN_AGE_MS, MAX_QUOTE_AGE_MS } from "./signalTrust.ts";

/**
 * Versioned methodology shown in the User guide: what each label looks for, what it can miss, when data updates and why a
 * number can be blank. Every threshold is built from the live rule constants so the printed guide cannot drift from the code.
 *
 * Bump METHODOLOGY_VERSION whenever a rule or freshness window changes.
 */
export const METHODOLOGY_VERSION = "2026.12.29";
export const METHODOLOGY_UPDATED = "29 December 2026";

const openMin = MAX_SCAN_AGE_MS / 60_000;
const closedMin = MAX_CLOSED_SCAN_AGE_MS / 60_000;
const quoteMin = MAX_QUOTE_AGE_MS / 60_000;

export interface LooksForItem {
  tag: string;
  looksFor: string;
  canMiss: string;
}

export const LOOKS_FOR: ReadonlyArray<LooksForItem> = [
  {
    tag: "Buy ready / status",
    looksFor: `Every required check passes: market breadth ≥ ${SETUP_BREADTH_MIN}%, liquidity ≥ ₹${LIQUIDITY_FLOOR.mcapCr} Cr market cap and ₹${LIQUIDITY_FLOOR.turnoverCr} Cr/day turnover, relative strength, trend, not extended, risk and pattern. A high-severity risk flag still holds it at Watch.`,
    canMiss: "News, results gaps, a breadth flip after the close and execution slippage. The rating is the share of checks passed, not a probability of winning, and the app never places orders.",
  },
  {
    tag: "Traders Adda Picks / Daily Brief Actionable",
    looksFor: "The shared Top Picks list (Weekly Top 5 merged with Ready to run): up to 6 Near pivot or Just broke out names first, up to 10 total, with real scan prices. Login, the Daily Brief and the pre-open email show the same names.",
    canMiss: "Price moves after the scan timestamp and broker-specific triggers. This is our own rule-based research list, not an institutional feed or a live executable quote.",
  },
  {
    tag: "Ready to run",
    looksFor: `Forming stage, RS ≥ ${READY_RULES.minRs}, within ${READY_RULES.maxUnderPivot}% under the breakout level, ≤ ${READY_RULES.maxFromHigh}% from the 52-week high, above the 50- and 200-day averages, ≥ ₹${READY_RULES.minTurnoverCr} Cr/day, quiet volume ≤ ${READY_RULES.dryUpAt}x normal; at most ${READY_RULES.limit} names.`,
    canMiss: "A pivot that fails, or a leader that runs without pulling back. This list is research, not a separately backtested strategy.",
  },
  {
    tag: "Swing stages (weekly)",
    looksFor: "A rule-based Weinstein / Market Strength approximation on weekly candles: 30-week moving average, stage label, pivot and RS.",
    canMiss: "Exact broker stage definitions, intraweek reversals and news. Not backtested in this app, and not a recommendation.",
  },
  {
    tag: "Breakout bases (daily)",
    looksFor: `Close above the 50-day average, 50-day above a 200-day average that rose over ${STAGE2_BASE_RULES.slopeLookbackSessions} sessions, a base built over up to ${STAGE2_BASE_RULES.highSessions} sessions and a breakout after ≥ ${STAGE2_BASE_RULES.minBreakoutSessions} sessions on ≥ ${STAGE2_BASE_RULES.confirmVolumeRatio}x the ${STAGE2_BASE_RULES.volumeAverageSessions}-session average volume.`,
    canMiss: "False breakouts: the backtest here found thin-volume breakouts lost money and volume-confirmed ones were close to breakeven. No proven edge; treat as a watch list.",
  },
  {
    tag: "RS (relative strength)",
    looksFor: "A 1–99 rank of one-year price performance among liquid stocks, used to order strength.",
    canMiss: "Sudden reversals, sector concentration, news and valuation. A high RS can already be extended; it does not predict the next move.",
  },
  {
    tag: "Positives and negatives",
    looksFor: `Fixed graded chart facts from ≥ ${MIN_PROSCONS_SESSIONS} daily sessions across Trend, Strength, Demand and Risk, with a −100…+100 tilt. Rules needing longer history are left out rather than guessed. The screener shows the compact +N / −N bar and can sort or filter by tilt.`,
    canMiss: "Fundamentals, news and regime changes. In our own 2022–2026 daily history, tilt 70+ beat the same-day median stock 53.7% of the time over 20 sessions (50% average, before costs) — a modest descriptive edge, not a forecast, a score of winning chances, or a buy/sell signal.",
  },
  {
    tag: "Changed since the previous close",
    looksFor: "Compares named rule grades on the last two completed closes and lists which ones gained or lost a grade, plus the tilt change. The Daily Changes panel also names stocks that entered or left a Stage 2 uptrend, broke out or failed a base.",
    canMiss: "RS is not compared because only today's rating is stored; a grade changing at a fixed threshold does not mean the whole setup changed. Description of what moved, not a signal or a recommendation.",
  },
  {
    tag: "Breakout checklist (chart tab)",
    looksFor: `Four measured checks on the latest completed daily close: close above the pivot, volume ≥ ${STAGE2_BASE_RULES.confirmVolumeRatio}x the ${STAGE2_BASE_RULES.volumeAverageSessions}-session average, close in the top half of the day's range, and quiet base volume ≤ ${READY_RULES.dryUpAt}x. Base depth and ${SETUP_BREADTH_MIN}% breadth appear as context.`,
    canMiss: "News, gaps and the next three sessions' follow-through, which cannot be known on the signal day. Our 2022–26 walk-forward test found volume-confirmed breakouts roughly breakeven after costs and no depth cutoff with an edge, so all four ticks are descriptive, not a buy signal.",
  },
  {
    tag: "Daily Market Brief",
    looksFor: "Previous-close snapshot, overnight global and commodity context, focus items, our own rule-based Actionable Top Picks and technical levels, in the same order in the email and in the app. Sections with no reliable free feed are named as unavailable rather than estimated.",
    canMiss: "No reliable free feed for FII/DII cash, an official GIFT Nifty quote, option OI/PCR, IPO/macro calendars or broker-radar triggers, so those are excluded. Delayed prices and an opening bias that can change before the 09:15 open.",
  },
  {
    tag: "Support & resistance / chart levels",
    looksFor: "Swing clusters with at least two touches within 25% of the daily close, shown as reference zones.",
    canMiss: "Gaps, news-driven breaks and different levels on weekly, monthly or intraday charts. Zones can fail; touches are not a probability of holding.",
  },
  {
    tag: "Market check (breadth gate)",
    looksFor: `At least ${SETUP_BREADTH_MIN}% of liquid stocks above their own 50-day average — the gate the ten-year backtest used. Nifty against its 200-day average is shown for information only.`,
    canMiss: "Fast reversals and narrowing leadership before breadth breaks. It is a condition for the tested rules, not a market forecast.",
  },
  {
    tag: "Sector Stage 2, Daily Changes, Stock Screener",
    looksFor: "Descriptive counts, entries/exits and filter matches computed from the current scan.",
    canMiss: "Small sectors swinging on one stock, a stale or failed refresh, and criteria that have not been backtested. A match is a candidate, not a signal.",
  },
  {
    tag: "Setup Lab & historical backtests",
    looksFor: "How fixed rules behaved on past daily prices, including stops, costs and exits.",
    canMiss: "Survivorship bias (history holds only stocks listed today), mostly one market regime and real-world slippage. Trying many combinations finds some that look good by chance; past results are not a promise.",
  },
];

export interface TimingRow {
  when: string;
  detail: string;
}

export const DATA_TIMING: ReadonlyArray<TimingRow> = [
  { when: "During the NSE session (09:15–15:30 IST)", detail: `A scan older than ${openMin} minutes is marked stale and Buy ready / Watch signals are paused until the next refresh. A quote older than ${quoteMin} minutes is marked delayed or stale.` },
  { when: "After the close, weekends and holidays", detail: `The last closed-session scan is valid for ${closedMin} minutes, then flagged as older than the last refresh. Scheduled scans and emails run on trading days only; missed slots are not backfilled.` },
  { when: "Pre-open (09:00–09:15 IST)", detail: "The Daily Market Brief uses the previous completed close plus whatever overnight sources are available; unavailable sections are named rather than filled with estimates." },
  { when: "Data source", detail: "Daily ratings, levels and scans use the delayed market feed. Admins can connect a broker for intraday charts, but ratings and levels still use the scan's data. Validate prices and place orders in your own broker." },
  { when: "Recently listed / short history", detail: `A stock needs ${MIN_RATED_SESSIONS} completed daily sessions before RS, price-action ratings and a trade plan are calculated. Below that it shows descriptive listing stats and “not rated yet”.` },
  { when: "Positives and negatives", detail: `Needs at least ${MIN_PROSCONS_SESSIONS} daily sessions. 200-day and one-year rules appear only once that much history exists.` },
  { when: "Liquidity floor", detail: `Trading signals use ₹${LIQUIDITY_FLOOR.mcapCr} Cr market cap and ₹${LIQUIDITY_FLOOR.turnoverCr} Cr/day median traded value. Core Setups screens use a wider ₹${SCREEN_FLOOR.turnoverCr} Cr/day floor; loosening screens never moves a trading signal.` },
  { when: "Bad or missing history", detail: "A contradictory but plausible OHLC bar is repaired; an untrustworthy one truncates history after that session. Expired cached history is reused only after a failed refresh, with a data warning that pauses signals for affected stocks." },
  { when: "Alerts and emails", detail: "Automatic sending is off by default in both hourly and pre-open schedulers. When enabled, they run only in their trading-day windows; a blank delivery window means sending is off, credentials are incomplete or no slot ran." },
];

export interface RuleVersionRow {
  name: string;
  value: string;
}

export const VERSIONED_RULES: ReadonlyArray<RuleVersionRow> = [
  { name: "Guide version", value: `${METHODOLOGY_VERSION} (updated ${METHODOLOGY_UPDATED})` },
  { name: "Market check", value: `≥ ${SETUP_BREADTH_MIN}% of liquid stocks above their 50-day average` },
  { name: "Main tested plan", value: "12% stop (8% tighter option), exit on a close under the 50-day average, 2% account risk, 20% single-stock cap, max 10 positions and 3 new buys a day" },
  { name: "Trading liquidity floor", value: `≥ ₹${LIQUIDITY_FLOOR.mcapCr} Cr market cap, ≥ ₹${LIQUIDITY_FLOOR.turnoverCr} Cr/day median turnover` },
  { name: "Screen-only floor", value: `≥ ₹${SCREEN_FLOOR.mcapCr} Cr market cap, ≥ ₹${SCREEN_FLOOR.turnoverCr} Cr/day` },
  { name: "Ready to run", value: `RS ≥ ${READY_RULES.minRs}, ≤ ${READY_RULES.maxUnderPivot}% under pivot, ≤ ${READY_RULES.maxFromHigh}% from high, ≥ ₹${READY_RULES.minTurnoverCr} Cr/day, dry-up ≤ ${READY_RULES.dryUpAt}x, limit ${READY_RULES.limit}` },
  { name: "Stage 2 / bases", value: `50DMA > 200DMA rising over ${STAGE2_BASE_RULES.slopeLookbackSessions} sessions; base ≥ ${STAGE2_BASE_RULES.minBreakoutSessions} sessions; breakout volume ≥ ${STAGE2_BASE_RULES.confirmVolumeRatio}x ${STAGE2_BASE_RULES.volumeAverageSessions}-day average` },
  { name: "Minimum rating history", value: `${MIN_RATED_SESSIONS} completed daily sessions` },
  { name: "Positives and negatives", value: `≥ ${MIN_PROSCONS_SESSIONS} daily sessions; tilt −100…+100, description only; screener preset tilt ≥ 70` },
  { name: "Breakout checklist (chart tab)", value: `description only, latest completed close; volume ≥ ${STAGE2_BASE_RULES.confirmVolumeRatio}x ${STAGE2_BASE_RULES.volumeAverageSessions}-day average, dry-up ≤ ${READY_RULES.dryUpAt}x, top-half close and market breadth ≥ ${SETUP_BREADTH_MIN}% shown as context; no depth cutoff` },
  { name: "Top Picks highlights", value: "Up to 6 Near pivot / Just broke out first, up to 10 total, shared across login, email and the in-app Daily Brief" },
  { name: "Freshness windows", value: `${openMin} min scan (open), ${closedMin} min scan (closed), ${quoteMin} min quote; current IST session date required` },
];

export interface Methodology {
  version: string;
  updated: string;
  looksFor: ReadonlyArray<LooksForItem>;
  timing: ReadonlyArray<TimingRow>;
  rules: ReadonlyArray<RuleVersionRow>;
}

export const METHODOLOGY: Methodology = {
  version: METHODOLOGY_VERSION,
  updated: METHODOLOGY_UPDATED,
  looksFor: LOOKS_FOR,
  timing: DATA_TIMING,
  rules: VERSIONED_RULES,
};
