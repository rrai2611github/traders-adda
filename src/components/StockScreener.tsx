"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { ScreenScan } from "@/hooks/useScreenScan";
import {
  DEFAULT_SCREENER_FILTER, RELATIVE_LEADERS_PRESET, SCREENER_PRESETS, matchesScreener, removeSavedScan, sortScreenerRows, toScreenerCsv,
  toTradingViewList, upsertSavedScan, type ScreenerFilter, type ScreenerSort, type ScreenerSortKey, type ScreenerStage,
} from "@/lib/screen/stockScreener";
import { formatPrice, toneClass } from "@/lib/format";
import { MAX_COMPARISON_SYMBOLS } from "@/lib/screen/stockComparison";
import { useSavedScans } from "@/hooks/useSavedScans";
import { StockSymbolButton } from "./StockDetailContext";
import { DataQualityNotice } from "./DataQualityNotice";
import { EmptyState, LoadingState, WorkspaceFrame, WorkspaceHero } from "./WorkspaceShell";
import { PnBar } from "./PnBar";

const PAGE = 100;
const RELATIVE_LEADERS_FILTER: ScreenerFilter = { ...DEFAULT_SCREENER_FILTER, ...RELATIVE_LEADERS_PRESET.filter };
const STAGES: { key: ScreenerStage; label: string }[] = [
  { key: "forming", label: "Base forming" },
  { key: "breakout", label: "Breakout" },
  { key: "climbing", label: "Climbing" },
  { key: "played-out", label: "Played out" },
];

const COLUMNS: { key: ScreenerSortKey; label: string }[] = [
  { key: "symbol", label: "Stock" },
  { key: "price", label: "Price" },
  { key: "changePercent", label: "Day" },
  { key: "rs", label: "RS" },
  { key: "vs50", label: "vs 50-DMA" },
  { key: "vs200", label: "vs 200-DMA" },
  { key: "fromHigh", label: "From 52W high" },
  { key: "turnoverCr", label: "₹ Cr/day" },
  { key: "mcap", label: "Mkt cap Cr" },
  { key: "baseWk", label: "Base" },
  { key: "tilt", label: "Positives / negatives" },
];

const pct = (value: number | null, digits = 1) => (value == null ? "—" : `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(digits)}%`);
const sameFilter = (a: ScreenerFilter, b: ScreenerFilter) => JSON.stringify(a) === JSON.stringify(b);

function numberInput(value: string): number | null {
  if (value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

export function StockScreener({ scan, error, loadingMessage, keep, comparisonSymbols, onToggleComparison }: {
  scan: ScreenScan | null;
  error: boolean;
  loadingMessage: string | null;
  keep: ((symbol: string) => boolean) | null;
  comparisonSymbols: ReadonlyArray<string>;
  onToggleComparison: (symbol: string) => void;
}) {
  const [filter, setFilter] = useState<ScreenerFilter>(DEFAULT_SCREENER_FILTER);
  const [sort, setSort] = useState<ScreenerSort>({ key: "rs", dir: "desc" });
  const [shown, setShown] = useState(PAGE);
  const { saved, savedLoading, savedSaving, savedError, persist } = useSavedScans();
  const [saveName, setSaveName] = useState("");
  const [note, setNote] = useState<string | null>(null);

  const flash = (message: string) => { setNote(message); window.setTimeout(() => setNote(null), 2500); };

  const rows = useMemo(() => (scan?.rows ?? []).filter((row) => !keep || keep(row.symbol)), [scan, keep]);
  const compared = useMemo(() => new Set(comparisonSymbols), [comparisonSymbols]);
  const sectors = useMemo(() => [...new Set(rows.map((row) => row.sector).filter((s): s is string => !!s))].sort(), [rows]);
  const matched = useMemo(() => sortScreenerRows(rows.filter((row) => matchesScreener(row, filter)), sort), [rows, filter, sort]);
  const relativeLeaderCount = useMemo(() => rows.filter((row) => matchesScreener(row, RELATIVE_LEADERS_FILTER)).length, [rows]);
  const relativeLeadersActive = sameFilter(filter, RELATIVE_LEADERS_FILTER);
  const savedMatches = useMemo(
    () => saved.map((item) => ({ name: item.name, rows: rows.filter((row) => matchesScreener(row, item.filter)) })).filter((item) => item.rows.length > 0),
    [rows, saved],
  );
  const visible = matched.slice(0, shown);
  const change = (patch: Partial<ScreenerFilter>) => { setFilter((current) => ({ ...current, ...patch })); setShown(PAGE); };
  const filtered = !sameFilter(filter, DEFAULT_SCREENER_FILTER);

  const onSort = (key: ScreenerSortKey) =>
    setSort((current) => (current.key === key ? { key, dir: current.dir === "desc" ? "asc" : "desc" } : { key, dir: key === "symbol" ? "asc" : "desc" }));

  const copyList = async () => {
    try { await navigator.clipboard.writeText(toTradingViewList(matched)); flash(`Copied ${matched.length} symbols for TradingView`); }
    catch { flash("Copy blocked by the browser; use Export CSV"); }
  };

  return (
    <WorkspaceFrame id="stock-screener" className="scroll-mt-28">
      <WorkspaceHero eyebrow="All stocks" icon="setups" title="Custom screener"
        description="Explore the current scan with transparent filters. Relative leaders are surfaced independently of breadth; the market gate remains separate from candidate discovery." />
      <div className="space-y-4 p-4 sm:p-5">
        {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">Scan refresh failed.{scan ? " Retained results may be stale." : " No results substituted."}</p>}
        {savedError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{savedError}</p>}
        <DataQualityNotice health={scan} updatedAt={scan?.updatedAt} />
        {!scan ? (error ? <EmptyState tone="error" title="Screener unavailable">The feed will retry automatically.</EmptyState> : <LoadingState rows={5} message={loadingMessage ?? "Loading the scan."} />) : (<>
          <section aria-label="Relative leaders" className="relative overflow-hidden rounded-2xl border border-slate-700 bg-gradient-to-br from-[#0b1a34] via-slate-900 to-slate-800 p-4 text-white shadow-lg sm:p-5">
            <div aria-hidden className="pointer-events-none absolute -right-12 -top-16 h-48 w-48 rounded-full bg-[#f0c14b]/10 blur-3xl" />
            <div className="relative grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-[#f0c14b]/15 px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.14em] text-[#f0c14b]">Breadth-independent research</span>
                  <span className="text-[11px] text-slate-300">Not a buy signal</span>
                </div>
                <h2 className="mt-2 text-lg font-black tracking-tight sm:text-xl">Relative leaders</h2>
                <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-300">
                  RS 80+ and within 10% of the 52-week high. Market breadth does not hide these candidates, but this scan does not override the market gate or stock-specific trade checks.
                </p>
                <div className="mt-3 flex flex-wrap gap-2 text-[10px] font-bold">
                  <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5">RS percentile 80+</span>
                  <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5">Within 10% of 52-week high</span>
                  <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5">Current scan · not backtested as a filter</span>
                </div>
              </div>
              <div className="flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-white/5 p-3 sm:min-w-[220px] sm:flex-col sm:items-stretch">
                <div>
                  <div className="text-[10px] font-black uppercase tracking-[0.12em] text-slate-400">Current candidates</div>
                  <div className="mt-0.5 font-mono text-2xl font-black tabular-nums text-white">{relativeLeaderCount.toLocaleString("en-IN")}</div>
                  <div className="text-[11px] text-slate-400">of {rows.length.toLocaleString("en-IN")} scan stocks</div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    aria-pressed={relativeLeadersActive}
                    disabled={!relativeLeaderCount}
                    onClick={() => {
                      setFilter(relativeLeadersActive ? DEFAULT_SCREENER_FILTER : RELATIVE_LEADERS_FILTER);
                      setSort({ key: "rs", dir: "desc" });
                      setShown(PAGE);
                    }}
                    className="shrink-0 rounded-xl bg-[#f0c14b] px-3.5 py-2.5 text-xs font-black text-[#0b1a34] shadow-sm transition hover:bg-[#f6d77f] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0c14b] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {relativeLeadersActive ? "Reset filters" : "Show leaders"}
                  </button>
                  <Link href="/#research" className="shrink-0 rounded-xl border border-white/15 px-3.5 py-2.5 text-center text-xs font-bold text-white transition hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f0c14b]">
                    Compare breadth
                  </Link>
                </div>
              </div>
            </div>
          </section>
          <p className="rounded-xl border border-border bg-raised px-3.5 py-2.5 text-xs leading-5 text-muted">
            <strong className="text-foreground">Evidence · Not validated:</strong> Custom and saved filter combinations are not historically replayed. Treat matches as research candidates; they do not change the tested Today&apos;s Picks.
          </p>
          <div className="space-y-3 rounded-xl border border-border bg-raised p-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-foreground">Presets</span>
              {SCREENER_PRESETS.map((preset) => {
                const next = { ...DEFAULT_SCREENER_FILTER, ...preset.filter };
                const active = sameFilter(filter, next);
                return <button key={preset.label} type="button" aria-pressed={active} onClick={() => { setFilter(active ? DEFAULT_SCREENER_FILTER : next); setShown(PAGE); }}
                  className={`rounded-full border px-3 py-1 ${active ? "border-emerald-600 bg-emerald-50 font-bold text-emerald-800" : "border-border bg-white text-muted hover:border-emerald-300"}`}>{preset.label}</button>;
              })}
              {filtered && <button type="button" onClick={() => { setFilter(DEFAULT_SCREENER_FILTER); setShown(PAGE); }} className="ml-auto font-bold text-accent underline">Reset all</button>}
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="block"><span className="font-bold text-foreground">Search</span>
                <input value={filter.search} onChange={(e) => change({ search: e.target.value })} placeholder="Symbol or name" className="mt-1 w-full rounded-lg border border-border bg-white px-3 py-2" /></label>
              <label className="block"><span className="font-bold text-foreground">Sector</span>
                <select value={filter.sector ?? ""} onChange={(e) => change({ sector: e.target.value || null })} className="mt-1 w-full rounded-lg border border-border bg-white px-3 py-2">
                  <option value="">All sectors</option>{sectors.map((s) => <option key={s} value={s}>{s}</option>)}</select></label>
              <label className="block"><span className="font-bold text-foreground">Stage</span>
                <select value={filter.stage ?? ""} onChange={(e) => change({ stage: (e.target.value || null) as ScreenerStage | null })} className="mt-1 w-full rounded-lg border border-border bg-white px-3 py-2">
                  <option value="">Any stage</option>{STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select></label>
              <label className="block"><span className="font-bold text-foreground">RS at least</span>
                <input type="number" min={1} max={99} inputMode="numeric" value={filter.minRs ?? ""} onChange={(e) => change({ minRs: numberInput(e.target.value) })} placeholder="1–99" className="mt-1 w-full rounded-lg border border-border bg-white px-3 py-2" /></label>
              <label className="block"><span className="font-bold text-foreground">Within % of 52W high</span>
                <input type="number" min={0} inputMode="decimal" value={filter.maxFromHigh ?? ""} onChange={(e) => change({ maxFromHigh: numberInput(e.target.value) })} placeholder="e.g. 10" className="mt-1 w-full rounded-lg border border-border bg-white px-3 py-2" /></label>
              <label className="block"><span className="font-bold text-foreground">₹ Cr/day at least</span>
                <input type="number" min={0} inputMode="decimal" value={filter.minTurnoverCr ?? ""} onChange={(e) => change({ minTurnoverCr: numberInput(e.target.value) })} placeholder="e.g. 25" className="mt-1 w-full rounded-lg border border-border bg-white px-3 py-2" /></label>
              <label className="block"><span className="font-bold text-foreground">Market cap Cr at least</span>
                <input type="number" min={0} inputMode="decimal" value={filter.minMcapCr ?? ""} onChange={(e) => change({ minMcapCr: numberInput(e.target.value) })} placeholder="e.g. 1000" className="mt-1 w-full rounded-lg border border-border bg-white px-3 py-2" /></label>
              <label className="block"><span className="font-bold text-foreground">Chart tilt at least</span>
                <input type="number" min={-100} max={100} inputMode="numeric" value={filter.minTilt ?? ""} onChange={(e) => change({ minTilt: numberInput(e.target.value) })} placeholder="70 = strongly positive" className="mt-1 w-full rounded-lg border border-border bg-white px-3 py-2" /></label>
              <label className="block"><span className="font-bold text-foreground">At most this many negatives</span>
                <input type="number" min={0} inputMode="numeric" value={filter.maxNegatives ?? ""} onChange={(e) => change({ maxNegatives: numberInput(e.target.value) })} placeholder="e.g. 3" className="mt-1 w-full rounded-lg border border-border bg-white px-3 py-2" /></label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={filter.above50} onChange={(e) => change({ above50: e.target.checked })} /><span className="font-bold text-foreground">Price above 50-DMA</span></label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={filter.above200} onChange={(e) => change({ above200: e.target.checked })} /><span className="font-bold text-foreground">Price above 200-DMA</span></label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={filter.liquidOnly} onChange={(e) => change({ liquidOnly: e.target.checked })} /><span className="font-bold text-foreground">Liquid stocks only</span></label>
            </div>
            <p className="text-[11px] text-muted">When enabled, a moving-average filter excludes stocks with unavailable trend data. Positives and negatives are graded chart facts from the last scan, not a recommendation; open a stock for the rule-by-rule list.</p>
            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
              <span className="font-bold text-foreground">Saved scans</span>
              {savedLoading && <span className="text-muted">Loading account scans…</span>}
              {!savedLoading && !saved.length && <span className="text-muted">None yet. Set your filters, name the scan and save it to your account.</span>}
              {saved.map((item) => (
                <span key={item.name} className="inline-flex overflow-hidden rounded-full border border-border bg-white">
                  <button type="button" onClick={() => { setFilter(item.filter); setShown(PAGE); }} className={`px-3 py-1 hover:bg-emerald-50 ${sameFilter(filter, item.filter) ? "font-bold text-emerald-800" : "text-foreground"}`}>{item.name}</button>
                  <button type="button" disabled={savedSaving} aria-label={`Delete saved scan ${item.name}`} onClick={() => { void persist(removeSavedScan(saved, item.name)); }} className="border-l border-border px-2 text-muted hover:bg-rose-50 hover:text-rose-700 disabled:opacity-40">×</button>
                </span>
              ))}
              <form className="ml-auto flex gap-2" onSubmit={(e) => {
                e.preventDefault();
                if (!saveName.trim() || savedLoading || savedSaving) return;
                void persist(upsertSavedScan(saved, { name: saveName, filter })).then((ok) => {
                  if (ok) { setSaveName(""); flash("Scan saved to your account"); }
                });
              }}>
                <input value={saveName} onChange={(e) => setSaveName(e.target.value)} placeholder="Name this scan" aria-label="Name for this scan" maxLength={60} className="w-40 rounded-lg border border-border bg-white px-3 py-1.5" />
                <button type="submit" disabled={!saveName.trim() || savedLoading || savedSaving} className="rounded-lg border border-border bg-white px-3 py-1.5 font-bold disabled:opacity-40">{savedSaving ? "Saving…" : "Save this scan"}</button>
              </form>
            </div>
          </div>

          <section aria-live="polite" aria-label="Saved scan matches" className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-extrabold text-emerald-950">In-app saved-scan matches <span className="font-medium text-emerald-800">· refreshed with the market scan</span></p>
              <p className="text-emerald-800">{scan.source.label} · {new Date(scan.updatedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST</p>
            </div>
            {savedLoading ? <p className="mt-2 text-emerald-900">Loading your saved criteria…</p>
              : !saved.length ? <p className="mt-2 text-emerald-900">Save a scan above to see daily matches here.</p>
                : !savedMatches.length ? <p className="mt-2 text-emerald-900">No saved scans match this scan snapshot.</p>
                  : <div className="mt-2 space-y-1.5">
                    {savedMatches.map((item) => <p key={item.name} className="text-emerald-950">
                      <span className="font-bold">{item.name}</span> · {item.rows.length} {item.rows.length === 1 ? "match" : "matches"}: {item.rows.slice(0, 8).map((row) => row.symbol).join(", ")}{item.rows.length > 8 ? `, +${item.rows.length - 8} more` : ""}
                    </p>)}
                  </div>}
            <p className="mt-2 text-[11px] text-emerald-800">Screening matches are informational, not buy recommendations. <Link href="/backtest" className="font-bold underline">Historical strategy tests</Link> use fixed supported rules, not your custom screener filters.</p>
          </section>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <p className="text-muted"><b className="text-foreground">{matched.length.toLocaleString("en-IN")}</b> of {rows.length.toLocaleString("en-IN")} stocks · {scan.source.label} · {new Date(scan.updatedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST</p>
            {comparisonSymbols.length > 0 && (
              <button type="button" onClick={() => document.getElementById("stock-comparison-title")?.scrollIntoView({ behavior: "smooth", block: "start" })} className="font-bold text-emerald-800 hover:underline">
                {comparisonSymbols.length} selected · jump to comparison ↓
              </button>
            )}
            <span role="status" className="text-emerald-700">{note}</span>
            <div className="ml-auto flex gap-2">
              <button type="button" disabled={!matched.length} onClick={copyList} className="rounded-lg border border-border bg-white px-3 py-1.5 font-bold disabled:opacity-40">Copy to TradingView</button>
              <button type="button" disabled={!matched.length} onClick={() => download(`stock-screener-${new Date().toISOString().slice(0, 10)}.csv`, toScreenerCsv(matched), "text/csv;charset=utf-8")} className="rounded-lg border border-border bg-white px-3 py-1.5 font-bold disabled:opacity-40">Export CSV</button>
            </div>
          </div>

          {!matched.length ? <EmptyState title="No stocks match these filters">Loosen a filter, or reset all.</EmptyState> : (
            <div className="max-h-[700px] overflow-auto rounded-xl border border-border">
              <table className="w-full min-w-[1130px] border-separate border-spacing-0 text-left text-xs">
                <thead className="sticky top-0 z-20 bg-raised text-[11px] uppercase tracking-wide text-muted"><tr>
                  {COLUMNS.map((col, index) => (
                    <th key={col.key} scope="col" aria-sort={sort.key === col.key ? (sort.dir === "asc" ? "ascending" : "descending") : "none"} className={`px-3 py-3 ${index === 0 ? "sticky left-0 z-30 bg-raised px-4" : ""}`}>
                      <button type="button" onClick={() => onSort(col.key)} className="font-bold uppercase tracking-wide hover:text-foreground">{col.label}{sort.key === col.key ? (sort.dir === "asc" ? " ▲" : " ▼") : ""}</button>
                    </th>
                  ))}
                </tr></thead>
                <tbody>{visible.map((row) => (
                  <tr key={row.symbol} className="odd:bg-white even:bg-slate-50 hover:bg-emerald-50">
                    <td className="sticky left-0 z-10 max-w-[240px] border-b border-border bg-inherit px-4 py-3">
                      <StockSymbolButton symbol={row.symbol} className="font-bold">{row.symbol}</StockSymbolButton>
                      <div className="mt-1 truncate text-muted">{row.name}</div>
                      {row.sector && <div className="truncate text-[11px] text-muted">{row.sector}</div>}
                      <button
                        type="button"
                        aria-pressed={compared.has(row.symbol)}
                        disabled={!compared.has(row.symbol) && comparisonSymbols.length >= MAX_COMPARISON_SYMBOLS}
                        title={!compared.has(row.symbol) && comparisonSymbols.length >= MAX_COMPARISON_SYMBOLS ? `Compare up to ${MAX_COMPARISON_SYMBOLS} stocks at once` : undefined}
                        onClick={() => onToggleComparison(row.symbol)}
                        className="mt-1 rounded border border-border bg-white px-2 py-0.5 text-[10px] font-bold text-emerald-800 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {compared.has(row.symbol) ? "Remove comparison" : "Compare"}
                      </button>
                    </td>
                    <td className="border-b border-border px-3 py-3 font-mono">₹{formatPrice(row.price)}</td>
                    <td className={`border-b border-border px-3 py-3 font-mono ${toneClass(row.changePercent)}`}>{pct(row.changePercent, 2)}</td>
                    <td className="border-b border-border px-3 py-3 font-mono font-bold text-accent">{row.rs ?? "—"}</td>
                    <td className={`border-b border-border px-3 py-3 font-mono ${row.vs50 == null ? "" : toneClass(row.vs50)}`}>{pct(row.vs50)}</td>
                    <td className={`border-b border-border px-3 py-3 font-mono ${row.vs200 == null ? "" : toneClass(row.vs200)}`}>{pct(row.vs200)}</td>
                    <td className="border-b border-border px-3 py-3 font-mono">{row.fromHigh == null ? "—" : `${Math.abs(row.fromHigh).toFixed(1)}%`}</td>
                    <td className="border-b border-border px-3 py-3 font-mono">{row.turnoverCr == null ? "—" : row.turnoverCr.toLocaleString("en-IN", { maximumFractionDigits: 1 })}</td>
                    <td className="border-b border-border px-3 py-3 font-mono">{row.mcap == null ? "—" : Math.round(row.mcap).toLocaleString("en-IN")}</td>
                    <td className="border-b border-border px-3 py-3">{row.stage ? <><div>{STAGES.find((s) => s.key === row.stage)?.label}</div>{row.baseWk != null && <div className="text-muted">{row.baseWk}w{row.baseDepth != null ? ` · ${row.baseDepth.toFixed(0)}% deep` : ""}</div>}</> : <span className="text-muted">—</span>}</td>
                    <td className="border-b border-border px-3 py-3"><PnBar pn={row.pn} symbol={row.symbol} /></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
          {matched.length > shown && <button type="button" onClick={() => setShown((n) => n + PAGE)} className="w-full rounded-xl border border-border bg-white py-2 text-xs font-bold hover:border-emerald-300">Show {Math.min(PAGE, matched.length - shown)} more ({(matched.length - shown).toLocaleString("en-IN")} left)</button>}
          <p className="text-[11px] leading-5 text-muted">The positives / negatives bar describes the chart as of the last scan; open a stock for every named rule. In our own past daily history, tilt 70+ beat the same-day median stock slightly more often than average (53.7% vs 50% over 20 sessions, before costs), so this is a descriptive filter, not a buy signal. <Link href="/playbook#what-it-looks-for" className="font-bold underline">What it looks for / can miss</Link></p>
        </>)}
      </div>
    </WorkspaceFrame>
  );
}
