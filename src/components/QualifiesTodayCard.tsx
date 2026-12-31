"use client";

import type { MorningBriefIdea } from "@/lib/screen/morningBrief";
import type { BuyHorizon } from "@/lib/screen/horizonSignal";
import { NavIcon } from "./NavIcons";
import { StockSymbolButton } from "./StockDetailContext";

const HORIZONS: ReadonlyArray<{ key: BuyHorizon; label: string }> = [
  { key: "short", label: "Short term" },
  { key: "mid", label: "Mid term" },
  { key: "long", label: "Long term" },
];

const two = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Pinned at the top of Today: the qualifying research ideas for the selected
 * horizon. Statuses come from the latest universe scan; no horizon plans and
 * no entry instructions are shown here.
 */
export function QualifiesTodayCard({
  ideas,
  horizon,
  onHorizonChange,
  loading,
  onViewAll,
  dataIssue,
  updatedAt,
}: {
  ideas: ReadonlyArray<MorningBriefIdea>;
  horizon: BuyHorizon;
  onHorizonChange: (horizon: BuyHorizon) => void;
  loading: boolean;
  onViewAll: () => void;
  dataIssue?: string | null;
  updatedAt?: number | null;
}) {
  const horizonLabel = `${HORIZONS.find((item) => item.key === horizon)!.label} horizon`;
  const asOf = typeof updatedAt === "number" && Number.isFinite(updatedAt)
    ? new Date(updatedAt).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" }) + " IST"
    : null;
  return (
    <section aria-labelledby="qualifies-today-title" className="board-card p-4 sm:p-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="board-eyebrow flex items-center gap-1.5"><NavIcon name="signals" size={14} /> Research · latest scan</span>
          <h2 id="qualifies-today-title" className="mt-1 text-base font-extrabold tracking-tight text-foreground">
            What qualifies today · {horizonLabel}
          </h2>
          <p className="mt-1 text-xs leading-5 text-muted">
            Research statuses, not entry instructions. Signals are hidden when data is stale or incomplete.
          </p>
          {asOf && <p className="mt-1 text-[11px] text-muted/75">Scan data as of {asOf}</p>}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <div role="group" aria-label="Research horizon" className="segmented-control">
            {HORIZONS.map((option) => (
              <button
                key={option.key}
                type="button"
                onClick={() => onHorizonChange(option.key)}
                aria-pressed={horizon === option.key}
                className="compact"
              >
                {option.label}
              </button>
            ))}
          </div>
          <button type="button" onClick={onViewAll} className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[11px] font-bold text-accent transition hover:bg-raised">
            All ideas →
          </button>
        </div>
      </header>

      {dataIssue ? (
        <p role="status" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-xs font-semibold text-amber-800">
          Signals paused: {dataIssue}
        </p>
      ) : ideas.length > 0 ? (
        <ul className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {ideas.map((idea, index) => {
            const blocked = !!idea.dataIssue;
            return (
              <li key={idea.symbol} className={`min-w-0 rounded-xl border px-3 py-2.5 ${blocked ? "border-amber-200 bg-amber-50/40" : "border-border bg-raised/55"}`}>
                <div className="flex items-baseline justify-between gap-2">
                  <StockSymbolButton symbol={idea.symbol} className="font-mono text-sm font-extrabold text-foreground">{idea.symbol}</StockSymbolButton>
                  <span className="shrink-0 font-mono text-[11px] font-bold text-muted/70">#{index + 1}</span>
                </div>
                <div className="mt-1 truncate text-[11px] text-muted">{idea.name}</div>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
                  <span className={`rounded-md border px-1.5 py-0.5 font-bold ${blocked ? "border-amber-200 bg-amber-50 text-amber-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>
                    {blocked ? "Data not fresh" : idea.statusLabel}
                  </span>
                  <span className="font-mono font-extrabold text-foreground">{idea.rating}%</span>
                  {idea.checks && <span className="text-muted">{idea.checks.passed}/{idea.checks.total} checks</span>}
                </div>
                {idea.failed && idea.failed.length > 0 && !blocked && (
                  <p className="mt-1 text-[11px] leading-4 text-muted"><span className="font-semibold text-foreground">Missing:</span> {idea.failed.slice(0, 3).join(", ")}{idea.failed.length > 3 ? "…" : ""}</p>
                )}
                {blocked ? (
                  <p className="mt-1 text-[11px] leading-4 text-amber-800">{idea.dataIssue}</p>
                ) : (
                  <>
                    {idea.entry != null && idea.stop != null && idea.target != null && (
                      <p className="mt-1 font-mono text-[11px] text-muted">Ref ₹{two.format(idea.entry)} · SL ₹{two.format(idea.stop)} · T1 ₹{two.format(idea.target)}</p>
                    )}
                    {idea.dataAsOf && <p className="mt-1 text-[10px] text-muted/70">Data: {idea.dataAsOf}</p>}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      ) : loading ? (
        <p className="mt-3 rounded-xl border border-slate-200 px-3 py-3 text-xs text-slate-500">Waiting for the universe scan to finish before ranking ideas…</p>
      ) : (
        <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-xs font-semibold text-amber-800">
          Nothing is Buy ready or on Watch on the latest scan. Treat today as a watchlist day, not an entry day.
        </p>
      )}

      <p className="mt-3 border-t border-border pt-2 text-[11px] leading-4 text-muted">
        Research only, not investment advice. Reference levels and horizon odds are on the Research tab; no order is placed here.
      </p>
    </section>
  );
}
