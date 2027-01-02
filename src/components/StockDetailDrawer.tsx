"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { TradePlanCard } from "./TradePlanCard";
import { TradeChecklist } from "./TradeChecklist";
import { PlanRehearsal } from "./PlanRehearsal";
import { FundamentalsPanel } from "./FundamentalsPanel";
import { useDailyCandles } from "@/hooks/useDailyCandles";
import { useFyersChartCandles } from "@/hooks/useFyersChartCandles";
import { useResultsDates, type ResultsDatesState } from "@/hooks/useResultsDates";
import type { ScreenScan } from "@/hooks/useScreenScan";
import { formatPercent, formatPrice } from "@/lib/format";
import { isFnO } from "@/lib/market/indexUniverses";
import { daysUntil, RESULTS_DATES_WINDOW_DAYS } from "@/lib/market/boardMeetings";
import type { Quote } from "@/lib/market/types";
import { quoteSourceLabel } from "@/lib/market/quoteQuality";
import { formatDataAsOf } from "@/lib/screen/signalTrust";
import { movingAverageBreadth } from "@/lib/screen/breadth";
import { SETUP_BREADTH_MIN, setupStatus } from "@/lib/screen/setupGate";
import type { RatedCheck } from "@/lib/screen/buyingStatus";
import type { ScannerPayload } from "@/lib/screen/chartinkScans";
import { groupScanBySector } from "@/lib/screen/commandCenter";
import { SCAN_STAGE_LABELS, stockConfluence, type SignalTone } from "@/lib/screen/confluence";
import { HORIZON_HOLDING, type BuyHorizon } from "@/lib/screen/horizonSignal";
import { horizonSummaries } from "@/lib/screen/horizonSummary";
import { canonicalBuyStatus, resolveShortStatus } from "@/lib/screen/stockStatus";
import type { TradePlan } from "@/lib/screen/tradePlan";
import { macroSector, UNCLASSIFIED } from "@/lib/industry";
import { timeframeAgreement } from "@/lib/screen/multiTimeframe";
import { TimeframeAgreementBadge } from "./TimeframeAgreementBadge";
import type { RsiEdgeSourcePayload } from "@/lib/screen/rsiEdgeSource";

import { LIQUIDITY_FLOOR } from "@/lib/screen/metrics";
import { displayScreenName } from "@/lib/screen/screenDisplayNames";
import { displayScannerSourceText } from "@/lib/screen/scannerSourceDisplay";
import { basicStats, MIN_RATED_SESSIONS, unratedReason, type UnratedReason } from "@/lib/screen/unrated";
import type { ReferenceRating } from "@/lib/screen/referenceRating";
import { BuyingStatusBadge } from "./BuyingStatusBadge";
import { ConfluenceBadge } from "./ConfluenceBadge";
import { MarketGateBanner } from "./MarketGateBanner";
import { ShortSellingStatusBadge } from "./ShortSellingStatusBadge";
import { PaRatingCard } from "./PriceActionRating";
import { ProChart, type ChartLevel } from "./ProChart";
import { StockQuickRead } from "./StockQuickRead";
import { StockSupportResistance } from "./StockSupportResistance";
import { ChartEvidence } from "./ChartEvidence";
import { ProsConsPanel } from "./ProsConsPanel";
import { BreakoutChecklist } from "./BreakoutChecklist";
import { CallHistoryCard } from "./CallHistoryCard";

const HORIZONS: { key: BuyHorizon; label: string; holding: string }[] = [
  { key: "short", label: "Short term", holding: HORIZON_HOLDING.short },
  { key: "mid", label: "Mid term", holding: HORIZON_HOLDING.mid },
  { key: "long", label: "Long term", holding: HORIZON_HOLDING.long },
];

const STAGE_LABELS = SCAN_STAGE_LABELS;
// The full snapshot history (about 3 years) so weekly and monthly charts have depth.
const CHART_HISTORY_SESSIONS = 750;

const signed = (value: number | null, suffix = "%") =>
  value == null ? "—" : `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(1)}${suffix}`;


function Kpi({ label, value, tone = "text-foreground", hint }: { label: string; value: string; tone?: string; hint?: string }) {
  return (
    <div className="surface-card px-3 py-2.5" title={hint}>
      <div className="stat-label text-[10px]">{label}</div>
      <div className={`mt-1 font-mono text-base font-bold tabular-nums ${tone}`}>{value}</div>
    </div>
  );
}

function CheckList({ checks }: { checks: RatedCheck[] }) {
  return (
    <ul className="grid gap-1.5 sm:grid-cols-2">
      {checks.map((check) => (
        <li key={check.key} className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
          check.pass ? "border-emerald-100 bg-emerald-50/60 text-emerald-800" : "border-rose-100 bg-rose-50/60 text-rose-800"
        }`}>
          <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10.5px] font-black text-white ${check.pass ? "bg-emerald-500" : "bg-rose-500"}`} aria-hidden>
            {check.pass ? "✓" : "✕"}
          </span>
          <span>{check.label}</span>
          <span className="sr-only">{check.pass ? "passes" : "fails"}</span>
        </li>
      ))}
    </ul>
  );
}

function Card({ title, subtitle, children, action }: { title: string; subtitle?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="surface-card p-4">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-foreground">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

const NSE_RESULTS_CALENDAR_URL = "https://www.nseindia.com/companies-listing/corporate-filings-board-meetings";

function formatCalendarDate(date: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

function formatCalendarRefresh(updatedAt: number): string {
  return `${new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  }).format(new Date(updatedAt))} IST`;
}

function ResultsCalendarCard({ symbol, state }: { symbol: string; state: ResultsDatesState }) {
  const shell = "rounded-2xl border p-4 shadow-sm";

  if (state.status === "loading") {
    return (
      <section aria-label="Results calendar" className={`${shell} border-border bg-surface`}>
        <h3 className="text-sm font-black text-foreground">Results calendar</h3>
        <p role="status" className="mt-1 text-xs text-muted">Checking the NSE results board-meeting calendar…</p>
      </section>
    );
  }

  if (state.status === "unavailable") {
    return (
      <section aria-label="Results calendar" className={`${shell} border-amber-200 bg-amber-50/70`}>
        <h3 className="text-sm font-black text-amber-950">Results calendar unavailable</h3>
        <p role="alert" className="mt-1 text-xs leading-5 text-amber-900">
          {state.error} Check the latest exchange filing before relying on event timing.
        </p>
        <a href={NSE_RESULTS_CALENDAR_URL} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-xs font-bold text-amber-900 underline">
          Verify on NSE ↗
        </a>
      </section>
    );
  }

  const { data, refreshError, stale } = state;
  const date = data.dates[symbol] ?? null;
  const days = date ? daysUntil(date, data.today) : null;
  const dateLabel = date ? formatCalendarDate(date) : null;
  const refreshedAt = formatCalendarRefresh(data.updatedAt);

  return (
    <section aria-label="Results calendar" className={`${shell} ${stale || refreshError ? "border-amber-200 bg-amber-50/70" : "border-border bg-surface"}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.14em] text-muted">NSE corporate calendar</p>
          <h3 className="mt-0.5 text-sm font-black text-foreground">Results board meeting</h3>
        </div>
        {date && days != null && (
          <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-black text-sky-800">
            {days === 0 ? "Scheduled today" : days < 0 ? "Listed date passed" : `In ${days} day${days === 1 ? "" : "s"}`}
          </span>
        )}
      </div>

      {date && dateLabel ? (
        <div className="mt-3">
          <time dateTime={date} className="font-mono text-lg font-black tabular-nums text-foreground">{dateLabel}</time>
          <p className="mt-1 text-xs leading-5 text-muted">This is the scheduled board-meeting date for a filing that mentions results; it is not a guaranteed results-release time.</p>
        </div>
      ) : (
        <p className="mt-3 rounded-xl border border-border bg-raised px-3 py-2 text-xs leading-5 text-muted">
          No results-related meeting is listed for {symbol} in the next {RESULTS_DATES_WINDOW_DAYS} days. This does not confirm that no results are due.
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2">
        <p className="text-[10px] leading-4 text-muted">Calendar last fetched {refreshedAt}.</p>
        <a href={NSE_RESULTS_CALENDAR_URL} target="_blank" rel="noopener noreferrer" className="text-xs font-bold text-accent underline underline-offset-2">
          Verify on NSE ↗
        </a>
      </div>
      {(stale || refreshError) && (
        <p role="status" className="mt-2 text-[11px] leading-4 text-amber-900">
          {refreshError
            ? `Calendar refresh failed: ${refreshError}. Showing the last successful snapshot.`
            : "This calendar snapshot is older than six hours. Verify the latest NSE filing."}
        </p>
      )}
    </section>
  );
}

const SIGNAL_TONES: Record<SignalTone, string> = {
  bull: "surface-card tile-good text-up",
  bear: "surface-card tile-bad text-down",
  neutral: "surface-card tile-warn text-warn",
  muted: "surface-card tile-neutral text-muted",
};

function UnratedNotice({ symbol, reason }: { symbol: string; reason: UnratedReason | null }) {
  if (!reason || reason.kind === "loading") {
    return (
      <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
        Ratings will appear once the NSE universe scan has loaded.
      </div>
    );
  }
  if (reason.kind === "recent-listing") {
    const stats = reason.stats;
    return (
      <Card
        title="Recently listed — not rated yet"
        subtitle={`${symbol} has ${reason.sessions} of the ${MIN_RATED_SESSIONS} daily sessions needed before bases, moving averages and oscillators can be measured. Ratings, trade plans and scanner matches start in about ${reason.remaining} more session${reason.remaining === 1 ? "" : "s"}.`}
        action={<span className="shrink-0 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-black uppercase tracking-[0.1em] text-sky-700">New listing</span>}
      >
        {stats ? (
          <>
            <div className="grid grid-cols-4 gap-2">
              <Kpi label="Listing open" value={`₹${formatPrice(stats.listingOpen)}`} hint="Open of the first traded session" />
              <Kpi label="Since listing" value={signed(stats.changeFromListing)} tone={stats.changeFromListing >= 0 ? "text-emerald-700" : "text-rose-700"} />
              <Kpi label="High since listing" value={`₹${formatPrice(stats.highSinceListing)}`} hint={`${stats.fromHigh.toFixed(1)}% below the high`} />
              <Kpi label="Low since listing" value={`₹${formatPrice(stats.lowSinceListing)}`} />
            </div>
            <p className="mt-3 text-xs text-slate-500">
              {stats.fromHigh <= 3
                ? "Trading near its post-listing high. "
                : stats.lastClose < stats.listingOpen
                  ? "Trading below its listing open. "
                  : `${stats.fromHigh.toFixed(1)}% below its post-listing high. `}
              Once rated, it becomes eligible for the IPO base and {displayScreenName("Blue sky")} setups. Reference only, not a buy signal.
            </p>
          </>
        ) : (
          <p className="text-xs text-slate-500">Loading daily history…</p>
        )}
      </Card>
    );
  }
  if (reason.kind === "below-floor") {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        {symbol} is below the liquidity floor (median daily turnover ≥ ₹{LIQUIDITY_FLOOR.turnoverCr} Cr and market cap ≥ ₹{LIQUIDITY_FLOOR.mcapCr} Cr)
        {reason.turnoverCr != null ? `; its median turnover is about ₹${reason.turnoverCr.toFixed(2)} Cr` : ""}. Thinly traded stocks give unreliable signals and are hard to exit, so it gets no Buy/Short-sell status, trade levels, picks or emails. RS and PA above are reference ratings only (shown from ₹1 Cr a day); RVOL and oscillators are not computed.
      </div>
    );
  }
  return (
    <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
      Loading daily history… If this message stays, the data provider has no daily history for {symbol}, so it cannot be rated.
    </div>
  );
}

function lifecycleDescription(stage: NonNullable<ScreenScan["rows"][number]["stage"]>): string {
  switch (stage) {
    case "forming":
      return "A base is forming. This describes the setup phase, not today's price move or a buy signal.";
    case "breakout":
      return "A fresh breakout. This describes the setup phase, not today's price move or a buy signal.";
    case "climbing":
      return "The breakout has remained active for 5+ sessions under completed-close exit rules. Price can still fall today; this is not a buy-zone or buy-ready signal.";
    case "played-out":
      return "This breakout setup has ended. The lifecycle label does not describe today's price move or a new trade signal.";
  }
}

/** Display-only RS/PA for a stock below the liquidity floor; null while loading or when it is under ₹1 Cr a day. */
function useReferenceRating(symbol: string, enabled: boolean): ReferenceRating | null {
  const [result, setResult] = useState<{ symbol: string; rating: ReferenceRating | null } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    fetch(`/api/market/reference-rating?symbol=${encodeURIComponent(symbol)}`, { cache: "no-store" })
      .then((response) => (response.ok ? (response.json() as Promise<ReferenceRating>) : null))
      .catch(() => null)
      .then((rating) => { if (alive) setResult({ symbol, rating }); });
    return () => { alive = false; };
  }, [enabled, symbol]);
  return enabled && result?.symbol === symbol ? result.rating : null;
}

export function StockDetailDrawer({
  symbol,
  isAdmin,
  onClose,
  scan,
  quote,
  scanners,
  rsiEdge,
  inWatchlist,
  onAddToWatchlist,
}: {
  symbol: string;
  isAdmin: boolean;
  onClose: () => void;
  scan: ScreenScan | null;
  quote: Quote | null;
  scanners: ScannerPayload | null;
  rsiEdge: RsiEdgeSourcePayload | null;
  inWatchlist: boolean;
  onAddToWatchlist: (symbol: string) => void;
}) {
  const [horizon, setHorizon] = useState<BuyHorizon>("mid");
  // Derive the tab from the symbol instead of resetting it in an effect: a new stock starts on Overview with no extra render.
  // Decision first: a new stock opens on its plan; chart, snapshot and research stay one tap away.
  const [tabState, setTabState] = useState<{ symbol: string; tab: "plan" | "chart" | "overview" | "research" }>({ symbol, tab: "plan" });
  const tab = tabState.symbol === symbol ? tabState.tab : "plan";
  const setTab = (next: "plan" | "chart" | "overview" | "research") => setTabState({ symbol, tab: next });
  const [resolvedPlan, setResolvedPlan] = useState<{ symbol: string; plan: TradePlan | null } | null>(null);
  const [telegramSending, setTelegramSending] = useState(false);
  const [telegramResult, setTelegramResult] = useState<{ kind: "success" | "error"; message: string } | null>(null);
  const onPlanChange = useCallback((symbol: string, plan: TradePlan | null) => {
    setResolvedPlan({ symbol, plan });
  }, []);
  const [linkCopiedFor, setLinkCopiedFor] = useState<string | null>(null);
  const linkCopied = linkCopiedFor === symbol;
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const resultsCalendar = useResultsDates();
  const history = useDailyCandles([symbol], CHART_HISTORY_SESSIONS);
  const candles = useMemo(() => history[symbol] ?? [], [history, symbol]);
  // Chart only: Fyers candles when logged in; ratings and levels stay on the scan's data.
  const fyersCandles = useFyersChartCandles(symbol, CHART_HISTORY_SESSIONS, isAdmin);
  const chartCandles = fyersCandles ?? candles;

  const row = useMemo(() => scan?.rows.find((item) => item.symbol === symbol) ?? null, [scan, symbol]);
  const extraRows = useMemo(() => (scan?.extraRows ?? []).filter((item) => item.symbol === symbol), [scan, symbol]);
  const breadthPercent = useMemo(() => movingAverageBreadth(scan?.rows ?? [], "vs50").percent, [scan]);
  const marketSetup = setupStatus(breadthPercent);
  const signal = useMemo(() => row ? canonicalBuyStatus({ row, breadthPercent, horizon }) : null, [breadthPercent, horizon, row]);
  const shortStatus = useMemo(() => row ? resolveShortStatus(row, breadthPercent).status : null, [breadthPercent, row]);
  const confluence = useMemo(() => stockConfluence(symbol, row, extraRows, scanners, rsiEdge), [extraRows, row, rsiEdge, scanners, symbol]);
  const signals = confluence.signals;
  /** Same ranking as the Sector strength page (average change), so the two views can never disagree. */
  const sectorRank = useMemo(() => {
    const sector = row ? macroSector(row.sector) : null;
    if (!scan?.rows || !sector || sector === UNCLASSIFIED) return null;
    const groups = groupScanBySector(scan.rows);
    const index = groups.findIndex((group) => group.sector === sector);
    if (index === -1) return null;
    return { sector, rank: index + 1, total: groups.length, avgChange: groups[index].avgChange };
  }, [row, scan]);
  const agreement = useMemo(() => timeframeAgreement(candles), [candles]);
  const unrated = useMemo(() => row ? null : unratedReason(symbol, scan, candles), [candles, row, scan, symbol]);
  // Unrated stocks still get descriptive price stats from their own daily candles.
  const basic = useMemo(() => row ? null : basicStats(candles), [candles, row]);
  const vs50 = row?.vs50 ?? basic?.vs50 ?? null;
  const vs200 = row?.vs200 ?? basic?.vs200 ?? null;
  const fromHigh = row?.fromHigh ?? basic?.fromHigh ?? null;
  const turnoverCr = row?.turnoverCr ?? basic?.turnoverCr ?? null;
  const notRated = !row && unrated != null && unrated.kind !== "loading" ? "Not rated" : "—";
  const notRatedHint = unrated?.kind === "below-floor"
    ? `Not rated: below the liquidity floor (median turnover ≥ ₹${LIQUIDITY_FLOOR.turnoverCr} Cr and market cap ≥ ₹${LIQUIDITY_FLOOR.mcapCr} Cr)`
    : unrated?.kind === "recent-listing" ? `Not rated: needs ${MIN_RATED_SESSIONS} sessions of history` : undefined;
  const reference = useReferenceRating(symbol, unrated?.kind === "below-floor");
  const refPa = reference?.paRating.status === "rated" ? reference.paRating : null;
  const refHint = "Reference only: below the liquidity floor, so no Buy/Short-sell status, trade levels, picks or emails. RS shows where it would rank among liquid stocks.";

  const price = quote?.ltp ?? row?.price ?? candles.at(-1)?.close ?? null;
  const changePercent = quote?.changePercent ?? row?.changePercent ?? null;
  const hasSessionMove = quote != null || row?.quoteTimestamp != null;
  const priceDataAsOf = formatDataAsOf(
    row ?? { quoteTimestamp: null, candleTimestamp: candles.at(-1)?.t ?? null },
    scan?.updatedAt,
  );
  const name = quote?.name ?? row?.name ?? symbol;
  const sector = quote?.sector ?? row?.sector;
  const fno = isFnO(symbol);

  const levels = useMemo<ChartLevel[]>(() => {
    const result: ChartLevel[] = [];
    const plan = resolvedPlan?.symbol === symbol ? resolvedPlan.plan : null;
    if (plan) {
      result.push(
        { label: "Entry", value: plan.entry, color: "#2563eb" },
        { label: "Stop", value: plan.stop, color: "#e11d48" },
        { label: "Optional partial profit", value: plan.t1, color: "#16a34a" },
      );
      if (plan.trailSma50 != null) result.push({ label: "50-day exit", value: plan.trailSma50, color: "#15803d" });
    }
    const pivot = row?.pivotPrice;
    if (pivot != null && !result.some((level) => Math.abs(level.value - pivot) / pivot < 0.002)) {
      result.push({ label: "Pivot", value: pivot, color: "#d97706" });
    }
    return result;
  }, [row, resolvedPlan, symbol]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    const body = document.body;
    const scrollY = window.scrollY;
    const previousStyles = {
      overflow: body.style.overflow,
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
    };
    body.style.overflow = "hidden";
    if (window.matchMedia("(max-width: 639px)").matches) {
      body.style.position = "fixed";
      body.style.top = `-${scrollY}px`;
      body.style.left = "0";
      body.style.right = "0";
      body.style.width = "100%";
    }
    return () => {
      Object.assign(body.style, previousStyles);
      window.scrollTo(0, scrollY);
    };
  }, []);

  const activeHorizon = HORIZONS.find((option) => option.key === horizon)!;

  const copyLink = async () => {
    const url = new URL(window.location.href);
    url.searchParams.set("stock", symbol);
    try {
      await navigator.clipboard.writeText(url.toString());
      setLinkCopiedFor(symbol);
    } catch {
      setLinkCopiedFor(null);
    }
  };

  const shareAnalysisToTelegram = async () => {
    setTelegramSending(true);
    setTelegramResult(null);
    try {
      const response = await fetch("/api/alerts/telegram", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "stock", symbol }),
      });
      const result = await response.json() as { ok?: boolean; error?: string; parts?: number };
      if (!response.ok || !result.ok) {
        throw new Error(result.error ?? `Telegram send failed (${response.status}).`);
      }
      setTelegramResult({ kind: "success", message: `Sent ${result.parts === 1 ? "message" : `${result.parts ?? 0} messages`} to your Telegram group.` });
    } catch (error) {
      setTelegramResult({ kind: "error", message: error instanceof Error ? error.message : "Telegram message could not be sent." });
    } finally {
      setTelegramSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 backdrop-blur-[2px] drawer-backdrop sm:items-stretch sm:justify-end" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`${symbol} stock details`}
        className="drawer-panel flex h-[100dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-[#f4f7f6] shadow-[0_-20px_70px_rgba(15,23,42,0.32)] sm:h-full sm:w-[min(1020px,94vw)] sm:rounded-none sm:shadow-[-30px_0_80px_rgba(15,23,42,0.35)]"
      >
        <header className="stock-detail-header shrink-0 border-b border-white/10 bg-gradient-to-r from-slate-950 via-slate-900 to-slate-800 px-3 py-3 text-white sm:px-6 sm:py-5">
          <div className="mx-auto mb-2 h-1 w-9 rounded-full bg-white/30 sm:hidden" aria-hidden />
          <div className="flex flex-wrap items-start justify-between gap-3 sm:flex-nowrap sm:gap-4">
            <div className="flex min-w-0 flex-1 basis-[200px] items-center gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#f0c14b]/15 text-sm font-black text-[#f0c14b] ring-1 ring-[#f0c14b]/30">
                {symbol.slice(0, 2)}
              </div>
              <div className="min-w-0">
                <p
                  className="text-[11px] font-black uppercase tracking-[0.2em] text-[#f0c14b]"
                >
                  {sector ?? "NSE equity"}{row?.stage ? ` · Trend lifecycle: ${STAGE_LABELS[row.stage]}` : ""}
                  {sectorRank && (
                    <span
                      title={`${sectorRank.sector} sector: ranked ${sectorRank.rank} of ${sectorRank.total} by average move today (${signed(sectorRank.avgChange)}). Same ranking as the Sector strength page.`}
                      className={`ml-2 rounded px-1.5 py-0.5 tracking-normal ring-1 ${
                        sectorRank.rank <= Math.ceil(sectorRank.total / 3)
                          ? "bg-emerald-400/15 text-emerald-300 ring-emerald-400/30"
                          : sectorRank.rank > sectorRank.total - Math.ceil(sectorRank.total / 3)
                            ? "bg-rose-400/15 text-rose-300 ring-rose-400/30"
                            : "bg-slate-400/15 text-slate-300 ring-slate-400/30"
                      }`}
                    >
                      Sector #{sectorRank.rank}/{sectorRank.total}
                    </span>
                  )}
                  {fno && (
                    <span title="Has NSE stock futures & options; can be shorted positionally" className="ml-2 rounded bg-sky-400/15 px-1.5 py-0.5 tracking-normal text-sky-300 ring-1 ring-sky-400/30">
                      F&amp;O
                    </span>
                  )}
                </p>
                <h2 className="mt-0.5 flex flex-wrap items-baseline gap-x-3 text-2xl font-black tracking-tight sm:text-3xl">
                  {symbol}
                  <span className="truncate text-sm font-semibold text-slate-400">{name !== symbol ? name : ""}</span>
                </h2>
                {row?.stage && (
                  <p className="mt-1 max-w-2xl text-[11px] leading-4 text-slate-300">
                    <span className="font-bold text-slate-200">Trend lifecycle:</span> {lifecycleDescription(row.stage)}
                  </p>
                )}
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void copyLink()}
                title="Copy a link that opens this stock on the current page"
                className="rounded-lg border border-white/15 px-3 py-2 text-xs font-bold text-white transition hover:bg-white/10"
              >
                {linkCopied ? "✓ Link copied" : "Copy link"}
              </button>
              {isAdmin && (
                <button
                  type="button"
                  disabled={telegramSending}
                  onClick={() => void shareAnalysisToTelegram()}
                  className="rounded-lg border border-sky-300/40 bg-sky-400/10 px-3 py-2 text-xs font-bold text-sky-100 transition hover:bg-sky-400/20 disabled:cursor-wait disabled:opacity-60"
                >
                  {telegramSending ? "Sending…" : "Share analysis to Telegram"}
                </button>
              )}
              <button
                type="button"
                disabled={inWatchlist}
                onClick={() => onAddToWatchlist(symbol)}
                className="rounded-lg border border-white/15 px-3 py-2 text-xs font-bold text-white transition hover:bg-white/10 disabled:cursor-default disabled:border-emerald-400/30 disabled:text-emerald-300 disabled:hover:bg-transparent"
              >
                {inWatchlist ? "✓ In watchlist" : "+ Watchlist"}
              </button>
              <button
                ref={closeRef}
                type="button"
                onClick={onClose}
                aria-label="Close stock details"
                className="rounded-lg border border-white/15 px-3 py-2 text-xs font-bold text-slate-300 transition hover:bg-white/10 hover:text-white"
              >
                ✕ <span className="ml-1 font-mono text-[11px] text-slate-500">Esc</span>
              </button>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-end gap-x-6 gap-y-2">
            <div className="font-mono text-3xl font-black tabular-nums">{price != null ? `₹${formatPrice(price)}` : "—"}</div>
            {hasSessionMove && changePercent != null && (
              <span
                aria-label={`Session move versus previous close: ${formatPercent(changePercent)}`}
                title="Current price change versus the previous session close; separate from the trend lifecycle."
                className={`mb-1 rounded-md px-2 py-0.5 font-mono text-sm font-black ${changePercent >= 0 ? "bg-emerald-500/15 text-emerald-300" : "bg-rose-500/15 text-rose-300"}`}
              >
                <span className="mr-1 font-sans text-[10px] font-bold uppercase tracking-wide opacity-75">Session move</span>
                {formatPercent(changePercent)}
              </span>
            )}
            <span className="mb-1 text-xs text-slate-400">
              {quote ? quoteSourceLabel(quote) : row ? "Scan snapshot" : "Last daily close"}
            </span>
            <TimeframeAgreementBadge agreement={agreement} dark />
          </div>
          {quote ? (
            <p className="mt-2 text-xs text-slate-400">
              Provider/session time {new Date(quote.timestamp).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST
              {quote.fetchedAt ? ` · Fetched ${new Date(quote.fetchedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST` : ""}
              {" · Cached quotes may be stale; do not assume this is an executable price."}
            </p>
          ) : (
            <p className="mt-2 text-xs text-slate-400">Data as of {priceDataAsOf}{scan?.sessionDateKey ? ` · Scan session ${scan.sessionDateKey}` : ""}.</p>
          )}
          {telegramResult && <p role={telegramResult.kind === "error" ? "alert" : "status"} className={`mt-2 text-xs ${telegramResult.kind === "error" ? "text-rose-300" : "text-emerald-300"}`}>{telegramResult.message}</p>}
        </header>

        <div className="stock-detail-scroll p-3 sm:p-5">
          <nav aria-label="Stock detail sections" className="workspace-tabs sticky top-0 z-20 mb-4 space-y-2 rounded-2xl border border-border bg-raised/95 p-2 shadow-sm backdrop-blur">
            <div className="grid grid-cols-4 gap-1">
              {([
                ["plan", "Plan"],
                ["chart", "Chart"],
                ["overview", "Quick read"],
                ["research", "Research"],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  aria-pressed={tab === key}
                  className="min-w-0 rounded-lg px-1.5 py-2 text-[10px] font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:px-3 sm:text-xs"
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5 border-t border-border px-1 pt-2 text-[10px] sm:text-[11px]">
              <span className="rounded-full border border-border bg-surface px-2.5 py-1 font-semibold text-muted">{quote ? "Quote snapshot" : row ? "Scan snapshot" : "Daily close history"}</span>
              <span className={`rounded-full border px-2.5 py-1 font-semibold ${marketSetup.breadthOk == null ? "tile-neutral text-muted" : marketSetup.allowed ? "tile-good text-up" : "tile-bad text-down"}`}>
                Market gate {marketSetup.breadthOk == null ? "unavailable" : marketSetup.allowed ? "open" : "blocked"}
              </span>
              {row && signal && !row.dataIssue && <span title="Horizon-specific research checklist; separate from the primary Trade plan." className={`rounded-full border px-2.5 py-1 font-semibold ${signal.status.key === "buy-ready" ? "tile-good text-up" : signal.status.key === "watch" ? "tile-warn text-warn" : signal.status.key === "extended" ? "tile-neutral text-accent" : "tile-bad text-down"}`}>Research · {activeHorizon.label}: {signal.status.label}</span>}
              {row?.dataIssue && <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 font-semibold text-amber-800">Data not fresh</span>}
            </div>
          </nav>
          <p className="ui-note mb-4 text-xs">Research only. The decision and chart are rule-based checks on app data, not investment advice; validate prices and place orders in your own broker.</p>

          <div className="space-y-4">
          <MarketGateBanner label="Market-wide setup check" breadth={breadthPercent} healthy={setupStatus(breadthPercent).allowed} threshold={SETUP_BREADTH_MIN} allowedText="strategy gate open" blockedText="new buys blocked" compact />
          <p className="text-[11px] text-slate-500">Market breadth is a market-wide filter, not this stock&apos;s Buy-ready verdict.</p>

          {tab === 'overview' && <>
            {row && (
              <StockQuickRead
                input={{ vs50, vs200, rs: row.rs ?? null, paScore: row.paRating?.score ?? null, rvol: row.rvol?.ratio ?? null, fromHigh, riskFlags: (row.riskFlags ?? []).map((flag) => flag.severity) }}
                candles={candles}
                price={price}
                checks={signal?.status.checks ?? null}
                flags={row.riskFlags ?? null}
              />
            )}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
              <Kpi label={reference?.rs != null ? "RS • reference" : "RS rating"} value={row?.rs != null ? String(Math.round(row.rs)) : reference?.rs != null ? String(reference.rs) : notRated} tone={row?.rs != null && row.rs >= 70 ? "text-emerald-700" : row?.rs != null && row.rs <= 30 ? "text-rose-700" : "text-slate-900"} hint={row ? "Relative strength percentile versus the NSE universe" : reference?.rs != null ? refHint : notRatedHint} />
              <Kpi label={refPa ? "PA • reference" : "PA rating"} value={row?.paRating?.score != null ? `${row.paRating.score} ${row.paRating.grade}` : row ? "-" : refPa ? `${refPa.score} ${refPa.grade}` : notRated} tone={row?.paRating?.score != null && row.paRating.score >= 70 ? "text-emerald-700" : row?.paRating?.score != null && row.paRating.score < 35 ? "text-rose-700" : "text-slate-900"} hint={row ? "Price Action Rating 0-100: trend, momentum, leadership, volume and stability. 85+ is about the top 5%." : refPa ? refHint : notRatedHint} />
              <Kpi label={row?.rvol?.projected ? "RVOL (proj.)" : "RVOL"} value={row?.rvol ? `${row.rvol.ratio.toFixed(1)}x` : "-"} tone={row?.rvol && row.rvol.ratio >= 1.5 ? "text-emerald-700" : row?.rvol && row.rvol.ratio < 1 ? "text-slate-500" : "text-slate-900"} hint={row?.rvol?.projected ? "Projected full-session volume vs the 50-day average, from volume so far" : "Session volume vs the 50-day average"} />
              <Kpi label="vs 50 DMA" value={signed(vs50)} tone={(vs50 ?? 0) >= 0 ? "text-emerald-700" : "text-rose-700"} />
              <Kpi label="vs 200 DMA" value={signed(vs200)} tone={(vs200 ?? 0) >= 0 ? "text-emerald-700" : "text-rose-700"} />
              <Kpi label="From 52W high" value={signed(fromHigh != null ? -fromHigh : null)} tone={fromHigh != null && fromHigh <= 15 ? "text-emerald-700" : "text-slate-900"} />
              <Kpi label="Turnover" value={turnoverCr != null ? `INR ${turnoverCr.toFixed(turnoverCr < 10 ? 2 : 1)} Cr` : "-"} tone={turnoverCr != null && turnoverCr >= LIQUIDITY_FLOOR.turnoverCr ? "text-slate-900" : "text-amber-700"} hint={row ? undefined : "Median daily traded value, last 50 sessions"} />
              <Kpi label="Oscillators" value={row?.oscillatorScore ? `${row.oscillatorScore.score.toFixed(1)}/15` : "-"} tone={row?.oscillatorScore && row.oscillatorScore.score >= 8 ? "text-emerald-700" : "text-slate-900"} />
            </div>

            {!row && unrated?.kind === "below-floor" && <UnratedNotice symbol={symbol} reason={unrated} />}

            {row?.riskFlags && row.riskFlags.length > 0 && (
              <section className={`rounded-2xl border p-4 ${row.riskFlags.some((flag) => flag.severity === "high") ? "border-rose-200 bg-rose-50/60" : "border-amber-200 bg-amber-50/60"}`}>
                <h3 className="text-sm font-black text-slate-900">Risk flags</h3>
                <p className="mt-0.5 text-xs text-slate-500">Red flags hold a Buy ready setup at Watch; amber ones are cautions.</p>
                <ul className="mt-2 space-y-1.5">{row.riskFlags.map((flag) => (<li key={flag.key} className="flex items-start gap-2 text-xs"><span className={`mt-0.5 shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-black uppercase tracking-wide ${flag.severity === "high" ? "bg-rose-600 text-white" : "bg-amber-400 text-amber-950"}`}>{flag.label}</span><span className="text-slate-700">{flag.detail}</span></li>))}</ul>
              </section>
            )}

            {!row && unrated?.kind !== "below-floor" && <UnratedNotice symbol={symbol} reason={unrated} />}

            <Card title="Ask assistant (this stock)" subtitle="Rule-based answers from app data. Opens assistant with stock context." action={<a href={`/assistant?symbol=${encodeURIComponent(symbol)}&q=${encodeURIComponent(`Summarize ${symbol} setup and main risks`)}`} className="text-xs font-bold text-emerald-700 underline">Open assistant</a>}>
              <div className="flex flex-wrap gap-2">
                <a href={`/assistant?symbol=${encodeURIComponent(symbol)}&q=${encodeURIComponent(`Summarize ${symbol} setup`)}`} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">Summarize setup</a>
                <a href={`/assistant?symbol=${encodeURIComponent(symbol)}&q=${encodeURIComponent(`What are the main risks for ${symbol}?`)}`} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">Main risks</a>
                <a href={`/assistant?symbol=${encodeURIComponent(symbol)}&q=${encodeURIComponent(`Is ${symbol} extended or late?`)}`} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">Extended / late?</a>
                <a href={`/assistant?symbol=${encodeURIComponent(symbol)}&q=${encodeURIComponent(`Is ${symbol} buy-ready?`)}`} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">Buy-ready?</a>
                <a href={`/assistant?symbol=${encodeURIComponent(symbol)}&q=${encodeURIComponent(`What changed for ${symbol} since the last close?`)}`} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">What changed?</a>
                <a href={`/assistant?symbol=${encodeURIComponent(symbol)}&q=${encodeURIComponent(`Why is ${symbol} on radar?`)}`} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">Why on radar?</a>
              </div>
            </Card>
          </>}

          {tab === 'chart' && <>
            <div>
              <ProChart candles={chartCandles} levels={levels} symbol={symbol} intraday={fyersCandles != null} />
              <p className="mt-1 text-right text-[11px] text-slate-500">{fyersCandles ? "Chart data: live broker feed (NSE). Daily/weekly/monthly plus 1m-1h intraday. Ratings and levels use the scanner's data." : isAdmin ? "Chart data: delayed market feed. Connect your broker on the Index scalp desk for intraday charts." : "Chart data: delayed market feed."}</p>
            </div>
            <ChartEvidence candles={candles} rs={row?.rs ?? null}
              paGrade={row?.paRating?.grade ?? refPa?.grade ?? null}
              paScore={row?.paRating?.score ?? refPa?.score ?? null}
              oscillatorScore={row?.oscillatorScore?.score ?? null}
              confluenceBullCount={confluence.bull.length} />
            <ProsConsPanel candles={candles} rs={row?.rs ?? null} />
            <BreakoutChecklist candles={candles} pivotPrice={row?.pivotPrice} dry={row?.dry} baseDepth={row?.baseDepth} breadth50={breadthPercent} />
            <StockSupportResistance candles={chartCandles} source={fyersCandles ? "Live broker feed" : "Delayed market feed"} />
            <Card title="Chart context" subtitle="Use chart levels as reference only; confirm with fresh execution data.">
              <div className="flex flex-wrap gap-2 text-xs text-slate-600">
                <span className="rounded-full bg-slate-100 px-2.5 py-1">Pivot / plan levels shown on chart when available</span>
                <span className="rounded-full bg-slate-100 px-2.5 py-1">Data source: {fyersCandles ? "Live broker feed" : "Delayed market feed"}</span>
              </div>
            </Card>
          </>}

          {tab === 'plan' && <>
            <ResultsCalendarCard symbol={symbol} state={resultsCalendar} />
            <TradePlanCard key={symbol} symbol={symbol} stockName={row?.name} onPlanChange={onPlanChange} resultsCalendar={resultsCalendar} />
            {row && <TradeChecklist row={row} candles={candles} resultsCalendar={resultsCalendar} />}
            <FundamentalsPanel symbol={symbol} sector={sector} />
            <details className="rounded-xl border border-slate-200 bg-white p-4">
              <summary className="cursor-pointer text-xs font-bold text-slate-700">Historical simulation — not a current trade plan</summary>
              <div className="mt-3 space-y-3">
                {isAdmin && <PlanRehearsal key={symbol} symbol={symbol} />}
                <a href={`/backtest?symbol=${encodeURIComponent(symbol)}`} className="block text-xs font-bold text-emerald-700 underline">Open the full historical backtest for {symbol}</a>
                {!isAdmin && <p className="text-[11px] leading-5 text-slate-500">Per-stock rehearsal is an admin tool. The historical backtest uses fixed strategy presets and is available to every member.</p>}
              </div>
            </details>
          </>}

          {tab === 'research' && <>
            <CallHistoryCard symbol={symbol} />
            {!row ? (unrated?.kind !== "below-floor" ? <UnratedNotice symbol={symbol} reason={unrated} /> : refPa ? <PaRatingCard rating={refPa} /> : null) : (
              <>
                {row.riskFlags && row.riskFlags.length > 0 && (
                  <section className={`rounded-2xl border p-4 ${row.riskFlags.some((flag) => flag.severity === "high") ? "border-rose-200 bg-rose-50/60" : "border-amber-200 bg-amber-50/60"}`}>
                    <h3 className="text-sm font-black text-slate-900">Risk flags</h3>
                    <p className="mt-0.5 text-xs text-slate-500">Red flags hold a Buy ready setup at Watch; amber ones are cautions.</p>
                    <ul className="mt-2 space-y-1.5">{row.riskFlags.map((flag) => (<li key={flag.key} className="flex items-start gap-2 text-xs"><span className={`mt-0.5 shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-black uppercase tracking-wide ${flag.severity === "high" ? "bg-rose-600 text-white" : "bg-amber-400 text-amber-950"}`}>{flag.label}</span><span className="text-slate-700">{flag.detail}</span></li>))}</ul>
                  </section>
                )}
                <PaRatingCard rating={row.paRating} />
                {row.dataIssue && (
                  <section className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
                    <h3 className="text-sm font-black text-amber-900">Signal paused — data not fresh</h3>
                    <p className="mt-1 text-xs leading-5 text-amber-900">{row.dataIssue} Research checks below are shown for context only and are not actionable until data is fresh/complete.</p>
                  </section>
                )}
                <Card title="Research checks — not a trade plan" subtitle={`${activeHorizon.label} — hold ${activeHorizon.holding}. Separate experimental research rules; ratings are not probabilities. They do not change the main trade plan.`} action={<div className="flex items-center gap-3"><ConfluenceBadge confluence={confluence} compact /><div className="flex overflow-hidden rounded-lg border border-slate-200 bg-slate-50">{HORIZONS.map((option) => (<button key={option.key} type="button" onClick={() => setHorizon(option.key)} className={`px-3 py-1.5 text-[11px] font-black transition ${horizon === option.key ? "bg-[#16894f] text-white" : "text-slate-500 hover:bg-white"}`}>{option.label}</button>))}</div></div>}>
                  {signal && (<div className="space-y-3"><div className="flex flex-wrap items-center gap-4"><BuyingStatusBadge status={signal.status} showMissing={false} /><p className="text-xs text-slate-500">{signal.status.detail}</p></div>{!row.dataIssue && (() => {
                    const hs = horizonSummaries(row, breadthPercent);
                    return (
                      <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
                        <div className="text-[10px] font-black uppercase tracking-[0.14em] text-slate-500">Status by holding period</div>
                        <div className="mt-2 grid gap-1.5 sm:grid-cols-3">
                          {hs.map((h) => (
                            <div key={h.horizon} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px]">
                              <span className="font-semibold text-slate-600">{h.label}</span>
                              <span className={`font-bold ${h.key === "buy-ready" ? "text-emerald-700" : h.key === "watch" ? "text-sky-700" : h.key === "extended" ? "text-amber-700" : "text-slate-600"}`}>{h.emoji} {h.statusLabel} <span className="font-mono text-[10px] font-semibold opacity-70">({h.passed}/{h.total})</span></span>
                            </div>
                          ))}
                        </div>
                        <p className="mt-1.5 text-[10px] leading-4 text-slate-500">Each period uses its own rules (breadth/RS/risk). Not a buy/sell recommendation.</p>
                      </div>
                    );
                  })()}{confluence.conflict && !row.dataIssue && (<p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">Scanners disagree on this stock: {confluence.bull.length} famil{confluence.bull.length === 1 ? "y" : "ies"} bullish, {confluence.bear.length} bearish. Treat this stock with extra caution.</p>)}{signal.noTrade && (<p className={`rounded-xl border px-3 py-2 text-xs ${row.dataIssue ? "border-amber-200 bg-amber-50 text-amber-900" : "border-rose-200 bg-rose-50 text-rose-900"}`}><span className="font-black">{signal.noTrade.reason}.</span> {signal.noTrade.detail}</p>)}<CheckList checks={signal.status.checks} /></div>)}
                </Card>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Card title="Short-sell checks" subtitle="Short ready (short selling) only when every bearish check passes. Research only; borrow, margin and stop placement are not assessed.">{shortStatus && (<div className="space-y-3"><ShortSellingStatusBadge status={shortStatus} />{!fno && (<p className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold leading-4 text-amber-800">Not in F&amp;O: a cash short-sell must be closed the same day, so this cannot be a swing short.</p>)}<CheckList checks={shortStatus.checks} /></div>)}</Card>
                  <Card title="Scanner matches" subtitle={`${signals.length} signal${signals.length === 1 ? "" : "s"} • ${confluence.bull.length} of 5 families bullish`} action={<ConfluenceBadge confluence={confluence} compact />}>{signals.length ? (<ul className="space-y-1.5">{signals.map((item) => (<li key={`${item.family}-${item.label}`} className={`flex items-center justify-between gap-3 rounded-lg border px-2.5 py-1.5 text-xs ${SIGNAL_TONES[item.tone]}`}><span className="min-w-0"><span className="block text-[10.5px] font-black uppercase tracking-[0.12em] opacity-60">{item.family}</span><span className="font-black">{displayScreenName(item.label)}</span></span>{item.detail && <span className="shrink-0 text-[11px] font-semibold capitalize opacity-80">{displayScannerSourceText(item.detail, isAdmin)}</span>}</li>))}</ul>) : (<p className="rounded-xl bg-slate-50 px-3 py-6 text-center text-xs text-slate-500">No scanner currently includes {symbol}.</p>)}{(!scanners || !rsiEdge) && (<p className="mt-2 text-[11px] text-slate-400">{!scanners ? "Trade Trigger results loading… " : ""}{!rsiEdge ? "RSI Edge results loading…" : ""}</p>)}</Card>
                </div>
                {(row.baseWk != null || row.pivotPrice != null) && (<Card title="Base structure"><div className="grid grid-cols-2 gap-2 sm:grid-cols-5"><Kpi label="Pivot" value={row.pivotPrice != null ? `INR ${formatPrice(row.pivotPrice)}` : "-"} /><Kpi label="From pivot" value={signed(row.ext)} tone={row.ext != null && row.ext > 10 ? "text-amber-700" : "text-slate-900"} /><Kpi label="Base length" value={row.baseWk != null ? `${row.baseWk} wk` : "-"} /><Kpi label="Base depth" value={row.baseDepth != null ? `${row.baseDepth.toFixed(1)}%` : "-"} /><Kpi label="Volume dry-up" value={row.dry != null ? `${row.dry.toFixed(2)}x` : "-"} /></div></Card>)}
              </>
            )}
          </>}

          <p className="pb-2 text-[11px] leading-5 text-muted">Technical analytics only — not investment advice. Validate every setup and size positions to your own risk.</p>
          </div>        </div>
      </aside>
    </div>
  );
}
