"use client";

import { useMemo } from "react";
import type { Candle } from "@/lib/market/types";
import { formatChartEvidence } from "@/lib/screen/chartEvidence";
import { pnCounts, prosAndCons } from "@/lib/screen/prosCons";

/** One line of descriptive chart evidence above the chart; named rule details stay in the panels below. */
export function ChartEvidence({ candles, rs, paGrade, paScore, oscillatorScore, confluenceBullCount }: {
  candles: ReadonlyArray<Candle>;
  rs?: number | null;
  paGrade?: string | null;
  paScore?: number | null;
  oscillatorScore?: number | null;
  confluenceBullCount?: number | null;
}) {
  const line = useMemo(() => formatChartEvidence({
    pn: pnCounts({ candles, rs }),
    paGrade,
    paScore,
    oscillatorScore,
    confluenceBullCount,
  }), [candles, rs, paGrade, paScore, oscillatorScore, confluenceBullCount]);
  const enough = useMemo(() => prosAndCons({ candles, rs }) != null, [candles, rs]);
  if (!enough && !paGrade && oscillatorScore == null && confluenceBullCount == null) return null;
  return (
    <div role="note" className="rounded-2xl border border-border bg-surface px-4 py-3 shadow-sm">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-[10px] font-black uppercase tracking-wide text-muted">Chart evidence</span>
        <span className="text-sm font-black text-foreground">{line}</span>
      </div>
      <p className="mt-1 text-[11px] leading-5 text-muted">Descriptions of separate chart layers, not a second status or a buy signal — even at tilt 70+. Open the panels below for every named rule.</p>
    </div>
  );
}
