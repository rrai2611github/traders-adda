"use client";

import { formatPercent, formatPrice, toneClass } from "@/lib/format";
import type { CallHistoryRow } from "@/lib/signalCalls/callLog";
import { useCallHistory } from "@/hooks/useCallHistory";
import { StockSymbolButton } from "./StockDetailContext";

const SURFACE_LABEL: Record<CallHistoryRow["call"]["surface"], string> = {
  email: "Top pick",
  "top-10-research": "Top 10 Research",
  qualifies: "What qualifies today",
};

function CallHistoryTable({ rows, showSymbol }: { rows: CallHistoryRow[]; showSymbol: boolean }) {
  if (!rows.length) {
    return (
      <p className="rounded-xl bg-slate-50 px-3 py-4 text-[11.5px] leading-5 text-slate-500">
        No saved call yet. Calls are saved the first time a stock appears in a Top pick, What qualifies today, or Top 10 Research.
      </p>
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[680px] text-left text-[11px]">
        <thead className="text-[10px] font-black uppercase tracking-[0.1em] text-slate-400">
          <tr>
            <th className="px-2 py-2">Day</th>
            {showSymbol && <th className="px-2 py-2">Stock</th>}
            <th className="px-2 py-2">Call</th>
            <th className="px-2 py-2 text-right">At call</th>
            <th className="px-2 py-2">Plan / checks</th>
            <th className="px-2 py-2 text-right">Move</th>
            <th className="px-2 py-2 text-right">R</th>
            <th className="px-2 py-2">Rule exit</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map(({ call, score, exitLabel }) => (
            <tr key={call.id} className="align-top">
              <td className="whitespace-nowrap px-2 py-2 font-mono font-bold text-slate-700">{call.sessionDate}</td>
              {showSymbol && (
                <td className="px-2 py-2">
                  <StockSymbolButton symbol={call.symbol} className="font-black text-slate-900">{call.symbol}</StockSymbolButton>
                  <div className="max-w-[170px] truncate text-[10px] text-slate-400">{call.name}</div>
                </td>
              )}
              <td className="px-2 py-2">
                <span className="block font-black text-slate-800">{call.statusLabel}</span>
                <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{SURFACE_LABEL[call.surface]}</span>
              </td>
              <td className="whitespace-nowrap px-2 py-2 text-right font-mono text-slate-800" title={call.dataAsOf ? `Data as of ${call.dataAsOf}` : undefined}>₹{formatPrice(call.price)}</td>
              <td className="px-2 py-2 text-slate-600">
                {call.buy != null ? (
                  <>
                    <span className="block">{call.surface === "email" ? "Buy" : "Entry"} ₹{formatPrice(call.buy)}</span>
                    <span className="block text-[10px] text-slate-400">
                      {call.stop != null ? `Stop ₹${formatPrice(call.stop)}` : "Stop —"}
                      {call.target1 != null ? ` · T1 ₹${formatPrice(call.target1)}` : ""}
                    </span>
                  </>
                ) : call.passed != null && call.total != null ? (
                  <>{call.passed}/{call.total} checks</>
                ) : <>—</>}
              </td>
              <td className={`whitespace-nowrap px-2 py-2 text-right font-mono font-bold ${toneClass(score.returnPercent ?? 0)}`}>
                {score.returnPercent == null ? "—" : formatPercent(score.returnPercent)}
              </td>
              <td className="whitespace-nowrap px-2 py-2 text-right font-mono text-slate-700">
                {score.r == null ? "—" : `${score.r > 0 ? "+" : ""}${score.r.toFixed(2)}R`}
              </td>
              <td className="px-2 py-2">
                <span
                  className="block font-bold text-slate-700"
                  title={score.exitPrice != null ? `Replay exit price ₹${formatPrice(score.exitPrice)} after ${score.sessions} session${score.sessions === 1 ? "" : "s"}. T1 ${score.hitTarget1 ? "reached" : "not reached"}.` : undefined}
                >
                  {exitLabel}
                </span>
                <span className="text-[10px] text-slate-400">{score.sessions} session{score.sessions === 1 ? "" : "s"}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 px-2 text-[10.5px] leading-4 text-slate-500">
        A rule exit is when the tested stop or the close-under-50-day rule would have ended the call. It is not an exit message sent to you.
        Research calls saved without a stop or target use a reference 12% stop replay, not a plan that was sent. Outcomes are replays on finished daily prices. Research only, not investment advice.
        {rows[0]?.call.dataAsOf ? ` Data as of ${rows[0].call.dataAsOf}.` : ""}
      </p>
    </div>
  );
}

/** Per-stock call history for the shared detail drawer. */
export function CallHistoryCard({ symbol }: { symbol: string }) {
  const { data, failed } = useCallHistory(symbol);
  return (
    <section className="surface-card p-4">
      <h3 className="text-sm font-black text-slate-900">Call history · {symbol}</h3>
      <p className="mt-0.5 text-[11px] text-slate-500">What the app surfaced, with the move since then. Research only.</p>
      <div className="mt-3">
        {failed && !data ? (
          <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-800">Call history could not be loaded. It will retry.</p>
        ) : !data ? (
          <p className="text-[11px] text-slate-500">Loading saved calls…</p>
        ) : <CallHistoryTable rows={data.calls} showSymbol={false} />}
      </div>
    </section>
  );
}

/** Newest saved calls across stocks, shown on Today without any prop plumbing. */
export function RecentCallHistoryCard() {
  const { data, failed } = useCallHistory(null);
  return (
    <section aria-labelledby="call-history-title" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="call-history-title" className="text-sm font-black text-slate-900">Saved calls</h2>
          <p className="text-[11px] text-slate-500">
            What the app highlighted, with the move since. Rule exits are shown, not claimed as messages sent. Research only.
          </p>
        </div>
        {data?.asOf && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-500">Prices through {data.asOf}</span>}
      </header>
      {failed && !data ? (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">Call history could not be loaded. It will retry.</p>
      ) : !data ? (
        <p className="py-4 text-center text-xs text-slate-500">Loading saved calls…</p>
      ) : <CallHistoryTable rows={data.calls} showSymbol />}
    </section>
  );
}
