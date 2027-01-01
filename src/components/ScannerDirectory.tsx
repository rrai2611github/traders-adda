"use client";

import { useMemo } from "react";
import type { ScreenScan } from "@/hooks/useScreenScan";
import type { ScannerPayload } from "@/lib/screen/chartinkScans";
import type { RsiEdgeSourcePayload } from "@/lib/screen/rsiEdgeSource";
import { StockSymbolButton } from "./StockDetailContext";
import {
  SCANNER_DIRECTORY,
  TRADING_STYLES,
  directoryCounts,
  directoryDataAsOf,
  directoryPreviewSymbols,
  scannerEvidence,
  type DirectoryDirection,
  type DirectoryEntry,
  type ScannerEvidenceLevel,
  type DirectoryFamily,
  type DirectoryTarget,
} from "@/lib/screen/scannerDirectory";
import { displayScreenText } from "@/lib/screen/screenDisplayNames";
import { displayScannerSourceText } from "@/lib/screen/scannerSourceDisplay";

/** Research tools that find stocks, followed by tools that time an entry. */
const GROUPS: Array<{ title: string; note: string; families: DirectoryFamily[] }> = [
  { title: "Stock lists", note: "Setups that find stocks worth a closer look.", families: ["Core Setups", "Monthly Setups", "Reversals"] },
  { title: "Signals", note: "Momentum readings and entry triggers on stocks already moving.", families: ["Trade Triggers", "RSI Edge", "RPCI & Oscillators"] },
];

const DIRECTION_STYLES: Record<DirectoryDirection, { label: string; chip: string; accent: string }> = {
  bull: { label: "Bullish", chip: "border-emerald-200 bg-emerald-50 text-emerald-800", accent: "bg-emerald-500" },
  bear: { label: "Bearish", chip: "border-rose-200 bg-rose-50 text-rose-800", accent: "bg-rose-500" },
  "counter-trend": { label: "Pullback buy", chip: "border-sky-200 bg-sky-50 text-sky-800", accent: "bg-sky-500" },
  experimental: { label: "Experimental", chip: "border-amber-200 bg-amber-50 text-amber-800", accent: "bg-amber-500" },
};

const HORIZON_CHIP: Record<DirectoryEntry["horizon"], string> = {
  short: "border-violet-200 bg-violet-50 text-violet-800",
  mid: "border-indigo-200 bg-indigo-50 text-indigo-800",
  long: "border-slate-300 bg-slate-100 text-slate-800",
};

const EVIDENCE_STYLES: Record<ScannerEvidenceLevel, string> = {
  historical: "border-sky-200 bg-sky-50 text-sky-800",
  limited: "border-amber-200 bg-amber-50 text-amber-900",
  unvalidated: "border-slate-200 bg-slate-50 text-slate-700",
};

export function StyleTag({ horizon }: { horizon: DirectoryEntry["horizon"] }) {
  const style = TRADING_STYLES[horizon];
  return (
    <span title={`Typical holding ${style.holding}`} className={`inline-flex max-w-full items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-black ${HORIZON_CHIP[horizon]}`}>
      {style.tag}
      <span className="truncate font-semibold opacity-70">· {style.holding}</span>
    </span>
  );
}

/** Every visible scanner as a card: what it looks for, its trading style and today's count. */
export function ScannerDirectory({
  scan,
  scanners,
  rsiEdge,
  onOpen,
  isAdmin,
}: {
  scan: ScreenScan | null;
  scanners: ScannerPayload | null;
  rsiEdge: RsiEdgeSourcePayload | null;
  onOpen: (target: DirectoryTarget) => void;
  isAdmin: boolean;
}) {
  const counts = useMemo(() => directoryCounts(scan, scanners, rsiEdge), [rsiEdge, scan, scanners]);
  const previews = useMemo(
    () => new Map(SCANNER_DIRECTORY.map((entry) => [entry.id, {
      symbols: directoryPreviewSymbols(entry, scan, scanners, rsiEdge),
      asOf: directoryDataAsOf(entry, scan, scanners, rsiEdge),
    }])),
    [rsiEdge, scan, scanners],
  );

  return (
    <section aria-labelledby="scanner-directory-title" className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3">
        <div>
          <h3 id="scanner-directory-title" className="text-sm font-black text-slate-900">Scanner directory</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            What each scanner looks for, its trading style and today&apos;s hit count (played-out setups and sub-floor triggers excluded). A hit is a candidate, not a recommendation.
          </p>
        </div>
      </header>
      <div className="space-y-6 p-4">
        {GROUPS.map((group) => (
          <section key={group.title} aria-label={group.title} className="space-y-3">
            <div className="border-b border-slate-100 pb-1.5">
              <h4 className="text-[12px] font-black uppercase tracking-[0.12em] text-slate-700">{group.title}</h4>
              <p className="text-[11px] text-slate-500">{group.note}</p>
            </div>
            {group.families.map((family) => {
              const entries = SCANNER_DIRECTORY.filter((entry) => entry.family === family);
              if (!entries.length) return null;
              const hits = entries.reduce((sum, entry) => sum + (counts.get(entry.id)?.count ?? 0), 0);
              return (
                <div key={family}>
                  <div className="mb-2 flex items-baseline gap-2 text-[11px] font-black uppercase tracking-[0.14em] text-slate-400">
                    <span>{family}</span>
                    <span className="font-semibold normal-case tracking-normal text-slate-400">{entries.length} scanner{entries.length === 1 ? "" : "s"} · {hits} hit{hits === 1 ? "" : "s"} today</span>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                    {entries.map((entry) => {
                      const count = counts.get(entry.id);
                      const preview = previews.get(entry.id);
                      const symbols = preview?.symbols ?? [];
                      const direction = DIRECTION_STYLES[entry.direction];
                      const evidence = scannerEvidence(entry);
                      return (
                        <article
                          key={entry.id}
                          className="group relative flex min-h-[12rem] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white p-3 pl-4 transition hover:border-emerald-300 hover:shadow-md"
                        >
                          <span className={`absolute inset-y-0 left-0 w-1 ${direction.accent}`} aria-hidden />
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-sm font-black leading-5 text-slate-900">{displayScannerSourceText(displayScreenText(entry.name), isAdmin)}</span>
                            <span className="shrink-0 text-right">
                              <span className="block font-mono text-xl font-black leading-6 tabular-nums text-slate-900">{count?.count ?? "—"}</span>
                              <span className="block text-[10px] font-semibold text-slate-400">{count?.count == null ? "stocks" : count.count === 1 ? "stock" : "stocks"}</span>
                            </span>
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            <StyleTag horizon={entry.horizon} />
                            <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-black ${direction.chip}`}>{direction.label}</span>
                            <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-black ${EVIDENCE_STYLES[evidence.level]}`}>
                              Evidence · {evidence.label}
                            </span>
                          </div>
                          <p className="mt-2 flex-1 text-[11px] leading-4 text-slate-600">{displayScannerSourceText(displayScreenText(entry.rule), isAdmin)}</p>
                          <p className="mt-2 rounded-lg bg-slate-50 px-2 py-1.5 text-[10px] leading-4 text-slate-600">{evidence.detail}</p>
                          <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
                            <span className="min-w-0">
                              <span className="block truncate font-semibold text-slate-400">{displayScannerSourceText(count?.detail ?? (count?.count == null ? "Waiting for scan data…" : count.count === 0 ? "No matches today" : "Current scan results"), isAdmin)}</span>
                              {preview?.asOf && <span className="mt-0.5 block text-[10px] text-slate-400">Data as of {preview.asOf}</span>}
                            </span>
                            <button
                              type="button"
                              onClick={() => onOpen(entry.target)}
                              className="shrink-0 rounded-lg px-2 py-1 font-black text-emerald-700 transition hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500"
                            >
                              Open scanner →
                            </button>
                          </div>
                          {symbols.length > 0 && (
                            <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2 text-[10px]">
                              <span className="font-bold uppercase tracking-wide text-slate-400">Preview</span>
                              {symbols.map((symbol) => (
                                <StockSymbolButton
                                  key={symbol}
                                  symbol={symbol}
                                  className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-black text-slate-700 hover:border-emerald-300 hover:bg-emerald-50"
                                >
                                  {symbol}
                                </StockSymbolButton>
                              ))}
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </section>
        ))}
      </div>
    </section>
  );
}
