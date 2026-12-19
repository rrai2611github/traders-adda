"use client";

import { useMemo } from "react";
import { useFundamentals } from "@/hooks/useFundamentals";
import { formatPercent, formatPrice } from "@/lib/format";
import type { ScanRow } from "@/hooks/useScreenScan";
import { MAX_COMPARISON_SYMBOLS } from "@/lib/screen/stockComparison";
import { StockSymbolButton } from "./StockDetailContext";

function metric(value: number | null, format: (value: number) => string): string {
  return value != null && Number.isFinite(value) ? format(value) : "—";
}

function stageLabel(stage: ScanRow["stage"]): string {
  if (!stage) return "—";
  if (stage === "played-out") return "Played out";
  if (stage === "forming") return "Base forming";
  return stage === "breakout" ? "Breakout" : "Climbing";
}

function FundamentalsSummary({ symbol, sector, available }: { symbol: string; sector?: string; available: boolean }) {
  if (!available || !sector) return <p className="text-xs text-muted">Company data unavailable without a current scan and sector classification.</p>;
  return <FundamentalsReport symbol={symbol} sector={sector} />;
}

function FundamentalsReport({ symbol, sector }: { symbol: string; sector: string }) {
  const state = useFundamentals(symbol, sector);
  if (state.phase === "loading") return <p className="text-xs text-muted">Loading company data…</p>;
  if (state.phase === "failed") return <p className="text-xs text-rose-700">{state.message}</p>;

  const { report } = state;
  return (
    <div className="min-w-[220px] space-y-2">
      <p className="font-bold text-foreground">{report.verdict === "unknown" ? "No overall assessment" : `Company health: ${report.verdict}`}</p>
      <p className="leading-5 text-muted">{report.headline}</p>
      <p className="text-[11px] text-muted">Financial quarter: {report.quarterEnd ?? "date unavailable"}</p>
      <ul className="space-y-1.5">
        {report.checks.map((check) => (
          <li key={check.key} className="leading-5 text-muted">
            <span className={`mr-1 rounded px-1 py-0.5 text-[10px] font-bold ${
              check.tone === "good" ? "bg-emerald-100 text-emerald-800"
                : check.tone === "warn" ? "bg-amber-100 text-amber-800"
                  : check.tone === "ok" ? "bg-slate-200 text-slate-700"
                    : "bg-slate-100 text-slate-500"
            }`}>{check.tone}</span>
            <b className="text-foreground">{check.label}.</b> {check.detail}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function StockComparisonPanel({
  symbols,
  rows,
  sourceLabel,
  updatedAt,
  onToggle,
  onClear,
}: {
  symbols: ReadonlyArray<string>;
  rows: ReadonlyArray<ScanRow>;
  sourceLabel: string | null;
  updatedAt: number | null;
  onToggle: (symbol: string) => void;
  onClear: () => void;
}) {
  const rowsBySymbol = useMemo(() => new Map(rows.map((row) => [row.symbol, row])), [rows]);
  if (symbols.length === 0) return null;

  const selectedRows = symbols.map((symbol) => rowsBySymbol.get(symbol) ?? null);
  const metrics: { label: string; value: (row: ScanRow) => string }[] = [
    { label: "Scan price", value: (row) => metric(row.price, (value) => `₹${formatPrice(value)}`) },
    { label: "Day change", value: (row) => metric(row.changePercent, formatPercent) },
    { label: "Relative strength", value: (row) => metric(row.rs, (value) => String(Math.round(value))) },
    { label: "Price vs 50-DMA", value: (row) => metric(row.vs50, formatPercent) },
    { label: "Price vs 200-DMA", value: (row) => metric(row.vs200, formatPercent) },
    { label: "Distance below 52-week high", value: (row) => metric(row.fromHigh, (value) => `${Math.abs(value).toFixed(1)}%`) },
    { label: "Turnover (₹ Cr/day)", value: (row) => metric(row.turnoverCr, (value) => value.toLocaleString("en-IN", { maximumFractionDigits: 1 })) },
    { label: "Market cap (₹ Cr)", value: (row) => metric(row.mcap, (value) => Math.round(value).toLocaleString("en-IN")) },
    { label: "Sector", value: (row) => row.sector ?? "—" },
    { label: "Setup stage", value: (row) => stageLabel(row.stage) },
    { label: "Base age / depth", value: (row) => row.baseWk == null ? "—" : `${row.baseWk} weeks${row.baseDepth == null ? "" : ` · ${row.baseDepth.toFixed(1)}% deep`}` },
  ];

  return (
    <section aria-labelledby="stock-comparison-title" className="overflow-hidden rounded-2xl border border-emerald-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-emerald-100 bg-emerald-50/60 px-4 py-3">
        <div>
          <h3 id="stock-comparison-title" className="text-sm font-black text-emerald-950">Side-by-side comparison</h3>
          <p className="mt-1 text-xs text-emerald-800">{symbols.length}/{MAX_COMPARISON_SYMBOLS} selected · Research context, not a buy ranking.</p>
          {sourceLabel && (
            <p className="mt-1 text-[11px] text-emerald-800">
              Technical facts: {sourceLabel}
              {updatedAt != null ? ` · ${new Date(updatedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST` : ""}
            </p>
          )}
        </div>
        <button type="button" onClick={onClear} className="rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-xs font-bold text-emerald-900 hover:bg-emerald-50">Clear selection</button>
      </header>
      {symbols.length < 2 ? (
        <p className="px-4 py-4 text-sm text-slate-600">Select one more stock from the screener or watchlist to compare.</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="min-w-full border-separate border-spacing-0 text-left text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-700">
                  <th scope="col" className="sticky left-0 z-10 min-w-40 border-b border-slate-200 bg-slate-50 px-3 py-3 font-bold">Metric</th>
                  {selectedRows.map((row, index) => {
                    const symbol = symbols[index];
                    return (
                      <th key={symbol} scope="col" className="min-w-[230px] border-b border-slate-200 px-3 py-3 align-top">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <StockSymbolButton symbol={symbol} className="font-black text-slate-900">{symbol}</StockSymbolButton>
                            <p className="mt-0.5 truncate font-normal text-muted">{row?.name ?? "Scan facts unavailable"}</p>
                          </div>
                          <button type="button" onClick={() => onToggle(symbol)} aria-label={`Remove ${symbol} from comparison`} className="shrink-0 rounded border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-slate-600 hover:bg-rose-50 hover:text-rose-700">Remove</button>
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {metrics.map((item) => (
                  <tr key={item.label} className="odd:bg-white even:bg-slate-50/60">
                    <th scope="row" className="sticky left-0 z-10 border-b border-slate-100 bg-inherit px-3 py-2 text-[11px] font-bold text-slate-600">{item.label}</th>
                    {selectedRows.map((row, index) => (
                      <td key={symbols[index]} className="border-b border-slate-100 px-3 py-2 font-mono text-slate-800">{row ? item.value(row) : "Not in current scan"}</td>
                    ))}
                  </tr>
                ))}
                <tr>
                  <th scope="row" className="sticky left-0 z-10 border-b border-slate-100 bg-slate-50 px-3 py-3 align-top text-[11px] font-bold text-slate-600">Company health</th>
                  {selectedRows.map((row, index) => (
                    <td key={symbols[index]} className="border-b border-slate-100 px-3 py-3 align-top">
                      <FundamentalsSummary symbol={symbols[index]} sector={row?.sector} available={row != null} />
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
          <p className="px-4 py-2 text-[10px] leading-4 text-slate-500">
            Missing scan values are shown as — or “Not in current scan.” Company data reflects the latest available reports (Yahoo Finance sales/profit; NSE ownership filings) and does not change tested picks or risk checks.
          </p>
        </>
      )}
    </section>
  );
}
