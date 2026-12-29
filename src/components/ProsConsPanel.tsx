"use client";

import { useMemo, useState } from "react";
import type { Candle } from "@/lib/market/types";
import { GRADE_LABEL, GRADE_TEXT, GROUPS, prosAndCons, prosConsChanges, type ProsConsChange, type ProsConsItem } from "@/lib/screen/prosCons";

const gradeTone = (grade: number) => grade > 0 ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-800";

function Side({ items, positive }: { items: ProsConsItem[]; positive: boolean }) {
  if (!items.length) return <p className="py-3 text-xs text-slate-500">Nothing on this side.</p>;
  return (
    <div className="space-y-3">
      {GROUPS.map((group) => {
        const rows = items.filter((x) => x.group === group);
        if (!rows.length) return null;
        return (
          <section key={group} aria-label={`${group} ${positive ? "positives" : "negatives"}`}>
            <h4 className="text-[11px] font-black uppercase tracking-wide text-slate-500">{group}</h4>
            <ul className="mt-1 divide-y divide-slate-100">
              {rows.map((x) => (
                <li key={x.id} className="py-2">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-bold text-slate-900">{x.name}</p>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black ${gradeTone(x.grade)}`}>{GRADE_LABEL[x.grade as Exclude<typeof x.grade, 0>]}</span>
                  </div>
                  <p className="text-xs font-semibold tabular-nums text-slate-700">{x.value}</p>
                  <p className="text-xs leading-5 text-slate-500">{x.comment}</p>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function ChangeStrip({ changes }: { changes: NonNullable<ReturnType<typeof prosConsChanges>> }) {
  const render = (items: ProsConsChange[], positive: boolean) => items.length ? (
    <div>
      <h4 className={`text-[11px] font-black uppercase tracking-wide ${positive ? "text-emerald-700" : "text-rose-700"}`}>
        {positive ? "Gained a grade" : "Lost a grade"} ({items.length})
      </h4>
      <ul className="mt-1 space-y-1">
        {items.map((x) => (
          <li key={x.id} className="text-xs leading-5 text-slate-700">
            <b>{x.name}:</b> {GRADE_TEXT[x.from]} → {GRADE_TEXT[x.to]}
          </li>
        ))}
      </ul>
    </div>
  ) : null;
  return (
    <section aria-label="Changed since the previous close" className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-black text-slate-900">Changed since the previous close</h4>
        <span className="text-[11px] font-semibold tabular-nums text-slate-600">Tilt {changes.tilt >= 0 ? "+" : "−"}{Math.abs(changes.tilt)}, was {changes.tiltBefore >= 0 ? "+" : "−"}{Math.abs(changes.tiltBefore)}</span>
      </div>
      {!changes.gained.length && !changes.lost.length ? (
        <p className="mt-2 text-xs text-slate-500">No graded rule changed between the last two completed closes.</p>
      ) : (
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          {render(changes.gained, true)}
          {render(changes.lost, false)}
        </div>
      )}
      <p className="mt-2 text-[11px] leading-4 text-slate-500">Named rule grades crossing a fixed threshold on two completed closes. RS is not compared because only today&apos;s rating is stored. Description, not a signal.</p>
    </section>
  );
}

/** Positives and negatives: plain graded facts about the chart, from the daily candles the drawer already loaded. */
export function ProsConsPanel({ candles, rs }: { candles: ReadonlyArray<Candle>; rs?: number | null }) {
  const result = useMemo(() => prosAndCons({ candles, rs }), [candles, rs]);
  const changes = useMemo(() => prosConsChanges({ candles, rs }), [candles, rs]);
  const [side, setSide] = useState<"p" | "n">("p");
  if (!result) {
    return (
      <section aria-label="Positives and negatives" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h3 className="text-sm font-black text-slate-900">Positives and negatives</h3>
        <p role="status" className="mt-2 text-xs text-slate-500">Not enough daily history yet. At least 60 sessions are needed.</p>
      </section>
    );
  }
  const np = result.positives.length;
  const nn = result.negatives.length;
  const marker = Math.min(100, Math.max(0, (result.tilt + 100) / 2));
  return (
    <section aria-label="Positives and negatives" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <h3 className="text-sm font-black text-slate-900">Positives and negatives</h3>
      <p className="mt-1 text-base font-black text-slate-900">{result.verdict}</p>
      <div className="mt-3" role="img" aria-label={`${np} positives, ${nn} negatives, tilt ${result.tilt} on a scale from -100 to +100`}>
        <div className="relative h-2 rounded-full bg-gradient-to-r from-rose-300 via-slate-200 to-emerald-300">
          <span className="absolute top-1/2 h-4 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded bg-slate-900" style={{ left: `${marker}%` }} />
        </div>
        <div className="mt-1 flex justify-between text-[10px] text-slate-500"><span>All negative</span><span>Balanced</span><span>All positive</span></div>
      </div>
      {changes && <ChangeStrip changes={changes} />}
      <div className="mt-3 flex gap-2" role="group" aria-label="Show">
        <button type="button" aria-pressed={side === "p"} onClick={() => setSide("p")}
          className={`rounded-full border px-3 py-1 text-xs font-bold ${side === "p" ? "border-emerald-600 bg-emerald-50 text-emerald-800" : "border-slate-200 text-slate-600"}`}>Positives {np}</button>
        <button type="button" aria-pressed={side === "n"} onClick={() => setSide("n")}
          className={`rounded-full border px-3 py-1 text-xs font-bold ${side === "n" ? "border-rose-600 bg-rose-50 text-rose-800" : "border-slate-200 text-slate-600"}`}>Negatives {nn}</button>
      </div>
      <div className="mt-2"><Side items={side === "p" ? result.positives : result.negatives} positive={side === "p"} /></div>
      <p className="mt-3 text-[11px] leading-5 text-slate-500">
        Each line is a fixed rule applied to {result.sessions} daily sessions{rs == null ? "" : " and the RS rating"}; {result.neutral.length} more sit in the middle and are not listed. It describes the chart. It is not a forecast and not a buy or sell signal.
      </p>
    </section>
  );
}
