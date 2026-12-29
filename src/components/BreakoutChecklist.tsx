"use client";

import { useMemo } from "react";
import type { Candle } from "@/lib/market/types";
import { breakoutChecklist, type BreakoutCheckState } from "@/lib/screen/breakoutChecklist";

const TONE: Record<BreakoutCheckState, { icon: string; badge: string }> = {
  pass: { icon: "✓", badge: "bg-emerald-50 text-emerald-800" },
  fail: { icon: "✕", badge: "bg-rose-50 text-rose-800" },
  na: { icon: "–", badge: "bg-slate-100 text-slate-600" },
};

/** Descriptive "Is this breakout valid?" checklist from the latest completed daily close, using our own thresholds. */
export function BreakoutChecklist({ candles, pivotPrice, dry, baseDepth, breadth50 }: {
  candles: ReadonlyArray<Candle>;
  pivotPrice?: number | null;
  dry?: number | null;
  baseDepth?: number | null;
  breadth50?: number | null;
}) {
  const result = useMemo(() => breakoutChecklist({ candles, pivotPrice, dry, baseDepth, breadth50 }), [candles, pivotPrice, dry, baseDepth, breadth50]);
  if (!result) return null;
  return (
    <section aria-label="Is this breakout valid?" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-black text-slate-900">Is this breakout valid?</h3>
        <span className="text-[11px] font-semibold text-slate-500">Latest completed daily close</span>
      </div>
      <p className="mt-1 text-xs font-bold text-slate-900">{result.headline}</p>
      <ul className="mt-3 divide-y divide-slate-100">
        {result.items.map((item) => (
          <li key={item.key} className="flex items-start gap-2.5 py-2">
            <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-black ${TONE[item.state].badge}`} aria-hidden="true">{TONE[item.state].icon}</span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900">{item.label}</p>
              <p className="text-xs tabular-nums text-slate-600">{item.detail}</p>
            </div>
          </li>
        ))}
      </ul>
      {result.context.length > 0 && (
        <p className="mt-2 text-[11px] leading-5 text-slate-500">{result.context.join(" ")}</p>
      )}
      <p className="mt-2 text-[11px] leading-5 text-slate-500">
        These are measured facts, not a buy signal or a forecast. &ldquo;Next 3 days stay above the pivot&rdquo; can only be checked after those closes.
        Our own 2022–26 walk-forward test found volume-confirmed breakouts roughly breakeven after costs, so a full set of ticks is not a recommendation.
      </p>
    </section>
  );
}
