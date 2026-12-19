"use client";

import { useEffect, useMemo, useState } from "react";
import type { DataHealth } from "@/lib/market/historyQuality";
import { macroSector } from "@/lib/industry";
import type { SectorRotationPeriod, SectorRotationResult } from "@/lib/screen/sectorRotation";
import type { ScanRow } from "@/hooks/useScreenScan";
import { useOpenStock } from "./StockDetailContext";
import { DataQualityNotice } from "./DataQualityNotice";
import { EmptyState, LoadingState } from "./WorkspaceShell";

interface Payload extends SectorRotationResult, DataHealth {
  updatedAt: number;
  source: { id: string; label: string; isRealtime: boolean };
  sessionDateKey: string;
  currentSessionIsLive: boolean;
  stale: boolean;
  refreshing: boolean;
}

const PERIODS: { key: SectorRotationPeriod; label: string }[] = [
  { key: "1w", label: "1 week" },
  { key: "1m", label: "1 month" },
  { key: "3m", label: "3 months" },
];

const formatReturn = (value: number | null) => value == null ? "—" : `${value > 0 ? "+" : ""}${value.toFixed(2)} pp`;
const formatBreadth = (value: number | null) => value == null ? "—" : `${value.toFixed(0)}%`;

function returnClass(value: number | null): string {
  return value == null ? "text-muted" : value > 0 ? "text-emerald-700" : value < 0 ? "text-rose-700" : "text-muted";
}

function formatSession(date: string | null): string {
  if (!date) return "unavailable";
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-IN", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function sectorMembers(rows: ReadonlyArray<ScanRow>): Map<string, ScanRow[]> {
  const grouped = new Map<string, ScanRow[]>();
  for (const row of rows) {
    if (!row.sector || row.liquid === false) continue;
    const sector = macroSector(row.sector);
    const members = grouped.get(sector) ?? [];
    members.push(row);
    grouped.set(sector, members);
  }
  for (const members of grouped.values()) {
    members.sort((left, right) => (right.turnoverCr ?? 0) - (left.turnoverCr ?? 0));
  }
  return grouped;
}

function sectorDailyMoves(rows: ReadonlyArray<ScanRow>): Map<string, number> {
  const grouped = new Map<string, number[]>();
  for (const row of rows) {
    if (!row.sector || row.liquid === false || !Number.isFinite(row.changePercent)) continue;
    const sector = macroSector(row.sector);
    const changes = grouped.get(sector) ?? [];
    changes.push(row.changePercent);
    grouped.set(sector, changes);
  }
  return new Map([...grouped].map(([sector, changes]) => [
    sector,
    changes.reduce((sum, value) => sum + value, 0) / changes.length,
  ]));
}

export function SectorRotationPanel({ rows, scanError }: { rows: ReadonlyArray<ScanRow>; scanError: boolean }) {
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [period, setPeriod] = useState<SectorRotationPeriod>("1m");
  const [picked, setPicked] = useState<string | null>(null);
  const openStock = useOpenStock();

  useEffect(() => {
    const controller = new AbortController();
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;

    const load = async () => {
      let delay = 60_000;
      try {
        const response = await fetch("/api/market/sector-rotation", { cache: "no-store", signal: controller.signal });
        const payload = await response.json() as Payload & { warming?: boolean; error?: string };
        if (response.status === 503 && payload.warming) {
          if (alive) {
            setProgress(payload.error ?? "Loading market history.");
            setError(null);
          }
          delay = 5_000;
          return;
        }
        if (!response.ok) throw new Error(payload.error ?? `Sector rotation request failed (HTTP ${response.status}).`);
        if (alive) {
          setData(payload);
          setError(null);
          setProgress(null);
        }
      } catch (failure) {
        if (controller.signal.aborted) return;
        console.error("[sector-rotation] Refresh failed:", failure);
        if (alive) {
          setError(failure instanceof Error ? failure.message : "Sector rotation refresh failed.");
          setProgress(null);
        }
      } finally {
        if (alive) timer = setTimeout(load, delay);
      }
    };

    void load();
    return () => {
      alive = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, []);

  const membersBySector = useMemo(() => sectorMembers(rows), [rows]);
  const dailyMoves = useMemo(() => sectorDailyMoves(rows), [rows]);
  const sorted = useMemo(() => {
    if (!data) return [];
    return [...data.sectors].sort((left, right) =>
      (right.returns[period].excessPercent ?? -Infinity) - (left.returns[period].excessPercent ?? -Infinity)
      || left.sector.localeCompare(right.sector));
  }, [data, period]);
  const benchmarkUnavailable = data?.benchmarkReturns[period] == null;

  return (
    <section className="rounded-2xl border border-border bg-surface p-5">
      <p className="text-xs font-black uppercase tracking-wide text-slate-400">Market · rotation</p>
      <h2 className="mt-1 text-2xl font-black tracking-tight text-foreground">Sector strength across timeframes</h2>
      <p className="mt-1 text-xs leading-5 text-muted">
        Sectors ranked by median eligible-stock return relative to the Nifty 50. Compare 5, 21, or 63 completed sessions;
        weekly direction compares this week with the previous week.
      </p>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Rank sectors by period" className="inline-flex rounded-xl border border-border bg-white p-1 shadow-sm">
          {PERIODS.map((item) => (
            <button
              key={item.key}
              type="button"
              aria-pressed={period === item.key}
              onClick={() => setPeriod(item.key)}
              className={`rounded-lg px-3 py-1.5 text-xs font-black transition ${
                period === item.key ? "bg-emerald-600 text-white shadow-sm" : "text-slate-500 hover:text-slate-900"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <span className="text-xs font-semibold text-muted">
          Close {formatSession(data?.asOf ?? null)} · {data?.source.label ?? "Market data"}
        </span>
      </div>

      {error && <p role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{error}{data ? " Retained results may be stale." : " No results substituted."}</p>}
      {progress && <p role="status" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">{progress}{data ? " Retained results may be stale." : ""}</p>}
      {data?.stale && <p role="status" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">The latest market snapshot does not match the active session; rankings may be stale.</p>}
      {data?.refreshFailure && <p role="status" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">Market refresh failed: {data.refreshFailure.message}</p>}
      {scanError && <p role="status" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">Stock drill-down data may be stale.</p>}
      <DataQualityNotice health={data} updatedAt={data?.updatedAt} />

      {!data ? (
        error ? <EmptyState tone="error" title="Sector rotation unavailable">The market feed will retry automatically.</EmptyState>
          : <LoadingState rows={5} message={progress ?? "Measuring sector strength."} />
      ) : !sorted.length ? (
        <EmptyState title="No sector data yet">The current scan does not contain enough eligible, classified stocks for sector comparisons.</EmptyState>
      ) : (
        <>
          {benchmarkUnavailable && (
            <p role="status" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              Nifty 50 history is unavailable for this period. Relative returns are withheld rather than ranked as zero.
            </p>
          )}
          <div className="mt-3 overflow-auto rounded-xl border border-border">
            <table className="w-full min-w-[980px] border-separate border-spacing-0 text-left text-xs">
              <thead className="bg-raised text-[10px] uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-3 py-3">Rank · sector</th>
                  <th scope="col" className="px-3 py-3">1W excess</th>
                  <th scope="col" className="px-3 py-3">1M excess</th>
                  <th scope="col" className="px-3 py-3">3M excess</th>
                  <th scope="col" className="px-3 py-3">Weekly direction</th>
                  <th scope="col" className="px-3 py-3">Above 20-DMA</th>
                  <th scope="col" className="px-3 py-3">Above 50-DMA</th>
                  <th scope="col" className="px-3 py-3">Above 200-DMA</th>
                  <th scope="col" className="px-3 py-3">Eligible</th>
                  <th scope="col" className="px-3 py-3" title="From the latest scan; may be provisional while the market is open.">1D scan avg</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((sector, index) => {
                  const isPicked = picked === sector.sector;
                  return (
                    <tr key={sector.sector} className="group">
                      <td className="border-b border-border px-3 py-3 font-bold">
                        <button
                          type="button"
                          aria-expanded={isPicked}
                          onClick={() => setPicked(isPicked ? null : sector.sector)}
                          className="text-left hover:text-emerald-700"
                        >
                          <span className="mr-2 font-mono text-muted">{index + 1}.</span>{sector.sector}
                        </button>
                      </td>
                      {PERIODS.map(({ key }) => {
                        const metric = sector.returns[key];
                        return (
                          <td key={key} className={`border-b border-border px-3 py-3 font-mono font-bold ${returnClass(metric.excessPercent)}`} title={`Coverage: ${metric.covered} of ${metric.total} eligible stocks`}>
                            {formatReturn(metric.excessPercent)}
                            <span className="ml-1 text-[10px] font-medium text-muted">{metric.covered}/{metric.total}</span>
                          </td>
                        );
                      })}
                      <td className="border-b border-border px-3 py-3">
                        {sector.weeklyMomentum.trend == null ? "—" : (
                          <span className={`font-semibold ${
                            sector.weeklyMomentum.trend === "improving"
                              ? "text-emerald-700"
                              : sector.weeklyMomentum.trend === "weakening" ? "text-rose-700" : "text-muted"
                          }`}>
                            {sector.weeklyMomentum.trend} ({formatReturn(sector.weeklyMomentum.changePp)})
                          </span>
                        )}
                        <span className="ml-1 text-[10px] text-muted">{sector.weeklyMomentum.covered}/{sector.weeklyMomentum.total}</span>
                      </td>
                      {(["20", "50", "200"] as const).map((window) => {
                        const metric = sector.breadth[window];
                        return (
                          <td key={window} className="border-b border-border px-3 py-3 font-mono" title={`Above average: ${metric.above} of ${metric.covered} stocks with complete history`}>
                            {formatBreadth(metric.percent)}
                            <span className="ml-1 text-[10px] text-muted">{metric.covered}/{metric.total}</span>
                          </td>
                        );
                      })}
                      <td className="border-b border-border px-3 py-3 font-mono text-muted">{sector.members}</td>
                      <td className={`border-b border-border px-3 py-3 font-mono font-bold ${returnClass(dailyMoves.get(sector.sector) ?? null)}`}>
                        {dailyMoves.has(sector.sector) ? `${(dailyMoves.get(sector.sector) ?? 0) > 0 ? "+" : ""}${(dailyMoves.get(sector.sector) ?? 0).toFixed(2)}%` : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <p className="mt-2 text-[11px] leading-5 text-muted">
            Relative return is the sector&apos;s median stock return minus the Nifty 50 return, in percentage points.
            Breadth uses completed closes and only stocks with enough history. Coverage is shown beside each value.
            The 1D average uses the latest scan and may be provisional intraday. This uses today&apos;s eligible constituents,
            not historical point-in-time membership; it is descriptive research, not a signal.
          </p>

          {picked && (
            <section aria-label={`${picked} constituents`} className="mt-4 rounded-xl border border-border bg-white p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-sm font-black text-foreground">{picked} · current scan constituents</h3>
                <button type="button" onClick={() => setPicked(null)} className="text-xs font-bold text-muted hover:text-foreground">Close</button>
              </div>
              <div className="flex flex-wrap gap-2">
                {(membersBySector.get(picked) ?? []).map((stock) => (
                  <button
                    key={stock.symbol}
                    type="button"
                    disabled={!openStock}
                    onClick={() => openStock?.(stock.symbol)}
                    className="rounded-lg border border-border bg-raised px-2.5 py-1.5 text-xs font-bold hover:border-emerald-300 hover:text-emerald-700 disabled:opacity-50"
                  >
                    {stock.symbol}
                  </button>
                ))}
                {!membersBySector.has(picked) && <span className="text-xs text-muted">Constituent scan data is unavailable.</span>}
              </div>
            </section>
          )}
        </>
      )}
    </section>
  );
}
