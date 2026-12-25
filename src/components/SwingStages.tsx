"use client";

import { useEffect, useMemo, useState } from "react";
import { formatPrice } from "@/lib/format";
import { StockSymbolButton } from "./StockDetailContext";
import { LivePrice } from "./LivePrice";
import { EmptyState, LoadingState, WorkspaceFrame, WorkspaceHero, WorkspaceTabs } from "./WorkspaceShell";
import { DataQualityNotice } from "./DataQualityNotice";
import { ListChangeNote, NewTag } from "./ListChangeNote";
import { useListChanges } from "@/hooks/useListChanges";
import { useHeaderSort } from "@/hooks/useHeaderSort";
import type { SwingStage, SwingStageRow, SwingStagesPayload } from "@/lib/screen/swingStages";

type Tab = "stage2" | "near" | "stage1" | "stage3" | "stage4" | "all";

const STAGE_LABEL: Record<SwingStage, string> = { 1: "Stage 1 Basing", 2: "Stage 2 Advancing", 3: "Stage 3 Topping", 4: "Stage 4 Declining" };
const STAGE_TONE: Record<SwingStage, string> = { 1: "bg-amber-100 text-amber-800", 2: "bg-emerald-100 text-emerald-800", 3: "bg-orange-100 text-orange-800", 4: "bg-rose-100 text-rose-800" };

export function SwingStages({ keep }: { keep: ((symbol: string) => boolean) | null }) {
  const [data, setData] = useState<SwingStagesPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("stage2");

  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      let delay = 60_000;
      try {
        const res = await fetch("/api/market/swing-stages", { cache: "no-store", signal: controller.signal });
        if (res.status === 503) {
          const body: { warming?: boolean; error?: string } = await res.json();
          if (body.warming) { if (alive) { setProgress(body.error ?? "Loading price history."); setError(null); } delay = 5000; return; }
          throw new Error(body.error ?? "Price history unavailable.");
        }
        if (!res.ok) throw new Error(`Swing stages request failed (HTTP ${res.status}).`);
        const payload: SwingStagesPayload = await res.json();
        if (alive) { setData(payload); setError(null); setProgress(null); }
      } catch (e) {
        if (controller.signal.aborted) return;
        console.error("[swing-stages] refresh failed:", e);
        if (alive) { setError(e instanceof Error ? e.message : "Refresh failed."); setProgress(null); }
      } finally { if (alive) timer = setTimeout(load, delay); }
    };
    void load();
    return () => { alive = false; controller.abort(); clearTimeout(timer); };
  }, []);

  const inView = useMemo(() => (data?.rows ?? []).filter((r) => !keep || keep(r.symbol)), [data, keep]);
  const counts = useMemo(() => ({
    stage2: inView.filter((r) => r.stage === 2).length,
    near: inView.filter((r) => (r.stage === 1 || r.stage === 2) && r.nearPivot).length,
    stage1: inView.filter((r) => r.stage === 1).length,
    stage3: inView.filter((r) => r.stage === 3).length,
    stage4: inView.filter((r) => r.stage === 4).length,
  }), [inView]);
  const rows = useMemo(() => {
    if (tab === "all") return inView;
    if (tab === "near") return inView.filter((r) => (r.stage === 1 || r.stage === 2) && r.nearPivot);
    const stage = tab === "stage1" ? 1 : tab === "stage2" ? 2 : tab === "stage3" ? 3 : 4;
    return inView.filter((r) => r.stage === stage);
  }, [inView, tab]);
  const { bindTable, rows: sortedRows } = useHeaderSort(rows, (r) => r.symbol);
  const changes = useListChanges(`swing-${tab}`, data ? rows.map((r) => r.symbol) : null);

  return (
    <WorkspaceFrame id="swing-stages" className="scroll-mt-28">
      <WorkspaceHero eyebrow="Swing research" icon="setups" title="Swing Stages (Weinstein 30W MA)"
        description="Weekly stage analysis using a 30-week MA slope: Stage 1 basing, Stage 2 advancing, Stage 3 topping, Stage 4 declining. Shows pivot distance, Mansfield RS, and volume breakout context. Research view, not buy/sell advice." />
      <WorkspaceTabs items={[
        { key: "stage2", icon: "📈", label: `Stage 2 (${counts.stage2})`, detail: "Uptrend: price above rising 30-week MA" },
        { key: "near", icon: "🎯", label: `Near pivot (${counts.near})`, detail: "Stage 1/2 stocks within 5% below pivot" },
        { key: "stage1", icon: "🟡", label: `Stage 1 (${counts.stage1})`, detail: "Basing / watchlist zone" },
        { key: "stage3", icon: "🟠", label: `Stage 3 (${counts.stage3})`, detail: "Topping / distribution risk" },
        { key: "stage4", icon: "🔻", label: `Stage 4 (${counts.stage4})`, detail: "Decline / avoid" },
        { key: "all", icon: "📋", label: `All (${inView.length})`, detail: "All staged liquid stocks" },
      ]} active={tab} onSelect={setTab} />
      <div className="space-y-4 p-4 sm:p-5">
        {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{error}{data ? " Retained results may be stale." : ""}</p>}
        {progress && data && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">{progress} Retained results may be stale.</p>}
        <DataQualityNotice health={data} updatedAt={data?.updatedAt} />
        {data && <p className="text-xs leading-5 text-muted">
          {counts.stage2} advancing • {counts.stage1} basing • {counts.near} near pivot • {counts.stage3} topping • {counts.stage4} declining • scanned {data.scanned} liquid stocks.
          {" "}Snapshot {new Date(data.updatedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST. Source: {data.source.label}. Benchmark for Mansfield RS: {data.benchmark}.
          {" "}This is a rule-based research view (30W MA + slope + base/pivot heuristics), not a recommendation.
        </p>}
        <details className="rounded-xl border border-border bg-raised p-3 text-xs leading-5 text-muted">
          <summary className="cursor-pointer font-bold text-foreground">How stages are calculated</summary>
          <p className="mt-2">Weekly candles are built from daily history. Stage uses a 30-week SMA and its 4-week slope. Stage 2 = price above rising MA (slope &gt; 0.75%). Stage 4 = below falling MA. Stage 3/1 are transition states after sustained closes across MA / flattening. Pivot is the recent base high (52-week lookback heuristic) used for “near pivot / extended” context.</p>
          <p className="mt-2">Mansfield RS is the stock/benchmark ratio vs its own 52-week average (weekly). Volume breakout flag means latest weekly volume &gt;= 2x 10-week average. Use with risk management and live-price verification.</p>
        </details>
        {data && <div className="overflow-hidden rounded-xl"><ListChangeNote changes={changes} /></div>}
        {!data ? error ? <EmptyState tone="error" title="Swing stages unavailable">The feed will retry automatically.</EmptyState> : <LoadingState rows={6} message={progress ?? "Calculating swing stages."} /> :
          !rows.length ? <EmptyState title="No stocks in this view">Try another stage tab or clear universe filters.</EmptyState> :
            <div className="max-h-[680px] overflow-auto rounded-xl border border-border">
              <table ref={bindTable} className="w-full min-w-[1080px] border-separate border-spacing-0 text-left text-xs">
                <thead className="sticky top-0 z-20 bg-raised text-[11px] uppercase tracking-wide text-muted"><tr>
                  <th className="sticky left-0 z-30 bg-raised px-4 py-3">Stock</th>
                  <th className="px-3 py-3">Stage</th>
                  <th className="px-3 py-3">Weeks</th>
                  <th className="px-3 py-3">Price / MA30</th>
                  <th className="px-3 py-3">MA Slope</th>
                  <th className="px-3 py-3">Pivot</th>
                  <th className="px-3 py-3">Mansfield RS</th>
                  <th className="px-3 py-3">Volume</th>
                  <th className="px-3 py-3">Note</th>
                </tr></thead>
                <tbody>{sortedRows.map((row) => <Row key={row.symbol} row={row} added={changes.added.has(row.symbol)} />)}</tbody>
              </table>
            </div>}
      </div>
    </WorkspaceFrame>
  );
}

function pct(v: number | null | undefined, digits = 1) {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${v > 0 ? "+" : ""}${v.toFixed(digits)}%`;
}

function Row({ row, added }: { row: SwingStageRow; added: boolean }) {
  return (
    <tr data-sort-key={row.symbol} className="odd:bg-white even:bg-slate-50 hover:bg-emerald-50">
      <td className="sticky left-0 z-10 max-w-[220px] border-b border-border bg-inherit px-4 py-3">
        <StockSymbolButton symbol={row.symbol} className="font-bold">{row.symbol}</StockSymbolButton>
        {added && <NewTag />}
        {row.nearPivot && <span className="ml-1 rounded bg-emerald-100 px-1 text-[10px] font-bold text-emerald-700">near pivot</span>}
        {row.breakoutVolume && <span className="ml-1 rounded bg-blue-100 px-1 text-[10px] font-bold text-blue-700">vol BO</span>}
        <div className="mt-1 truncate text-muted">{row.name}</div>
        <div className="mt-1"><LivePrice symbol={row.symbol} fallbackPrice={row.close} fallbackChange={row.changePercent} /></div>
      </td>
      <td className="border-b border-border px-3 py-3"><span className={`rounded-full px-2 py-1 text-[11px] font-bold ${STAGE_TONE[row.stage]}`}>{STAGE_LABEL[row.stage]}</span></td>
      <td className="border-b border-border px-3 py-3 font-mono">{row.weeksInStage}</td>
      <td className="border-b border-border px-3 py-3">
        <div className="font-mono">₹{formatPrice(row.close)}</div>
        <div className={`mt-1 font-mono ${row.priceVsMaPct >= 0 ? "text-emerald-700" : "text-rose-700"}`}>{pct(row.priceVsMaPct)} vs MA</div>
        <div className="text-[11px] text-muted">MA30 ₹{formatPrice(row.ma30)}</div>
      </td>
      <td className={`border-b border-border px-3 py-3 font-mono font-bold ${row.maSlopePct > 0.75 ? "text-emerald-700" : row.maSlopePct < -0.75 ? "text-rose-700" : "text-amber-700"}`}>{pct(row.maSlopePct, 2)}</td>
      <td className="border-b border-border px-3 py-3">
        {row.pivot ? <><div className="font-mono">₹{formatPrice(row.pivot)}</div><div className={`mt-1 font-mono ${row.nearPivot ? "text-emerald-700 font-bold" : row.extended ? "text-amber-700" : "text-muted"}`}>{pct(row.pivotDistPct)}</div></> : <span className="text-muted">—</span>}
      </td>
      <td className={`border-b border-border px-3 py-3 font-mono ${(row.rsMansfield ?? 0) >= 0 ? "text-emerald-700" : "text-rose-700"}`}>{row.rsMansfield == null ? "—" : pct(row.rsMansfield)}</td>
      <td className={`border-b border-border px-3 py-3 font-mono ${row.breakoutVolume ? "text-emerald-700 font-bold" : "text-muted"}`}>{row.volumeRatio == null ? "—" : `${row.volumeRatio.toFixed(2)}x`}</td>
      <td className="border-b border-border px-3 py-3 text-muted">{row.note}</td>
    </tr>
  );
}
