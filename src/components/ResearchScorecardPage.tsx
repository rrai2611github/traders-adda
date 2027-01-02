"use client";

import { useEffect, useState } from "react";
import { AppShell } from "./AppShell";
import { EmptyState, LoadingState, WorkspaceFrame, WorkspaceHero } from "./WorkspaceShell";
import { formatPrice } from "@/lib/format";
import { EVIDENCE_MAX_PICK_HISTORY_ROWS, EVIDENCE_MIN_SAMPLE } from "@/lib/signalCalls/researchEvidence";
import type {
  EvidenceCohortSummary,
  EvidenceMilestoneSummary,
  EvidencePickHistoryRow,
  EvidenceMilestoneSessions,
  ResearchEvidenceReport,
} from "@/lib/signalCalls/researchEvidence";

const percent = (value: number | null) => value == null ? "—" : `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
const dates = (value: string | null) => value
  ? new Date(`${value}T12:00:00+05:30`).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" })
  : "—";

const SURFACE: Record<EvidenceCohortSummary["surface"], string> = {
  "top-10-research": "Top 10 research",
  qualifies: "Qualifies today",
  "traders-adda-picks": "Traders Adda Picks",
};

const HORIZON: Record<EvidenceCohortSummary["horizon"], string> = {
  short: "Short term",
  mid: "Mid term",
  long: "Long term",
  pick: "Daily Picks",
};

const BREADTH: Record<EvidenceCohortSummary["breadthBand"], string> = {
  "below-35": "Below 35%",
  "35-to-under-50": "35–49%",
  "50-or-higher": "50%+",
  unavailable: "Unavailable",
};

const STATUS: Record<string, string> = {
  "buy-ready": "Buy ready",
  watch: "Watch",
  extended: "Extended",
  avoid: "Avoid",
  buy: "Buy plan ready",
  paper: "Paper trade",
  wait: "Wait",
  skip: "Don't chase",
};

function OutcomeCell({ summary }: { summary: EvidenceMilestoneSummary }) {
  if (summary.samples === 0) {
    return (
      <div className="min-w-[160px] text-xs text-slate-500">
        {summary.pendingSignals > 0 ? `Awaiting closes · ${summary.pendingSignals} pending` : "No completed outcomes"}
        {summary.unavailableSignals > 0 && <div className="mt-1 text-amber-700">{summary.unavailableSignals} unavailable</div>}
      </div>
    );
  }
  return (
    <div className="min-w-[190px] space-y-1 text-xs">
      <div className={`font-bold ${summary.conclusive ? "text-slate-800" : "text-amber-800"}`}>
        {summary.conclusive ? "Sample reached" : `Provisional · ${summary.samples}/${EVIDENCE_MIN_SAMPLE}`}
        {" "}({summary.samples} samples, {summary.distinctSymbols} symbols)
      </div>
      <div>Median after cost estimate <b>{percent(summary.medianReturnAfterCostsPercent)}</b></div>
      <div>Median excess vs Nifty <b>{percent(summary.medianExcessVsNiftyPercent)}</b></div>
      <div>Positive after cost estimate <b>{summary.positiveAfterCostsPercent == null ? "—" : `${summary.positiveAfterCostsPercent.toFixed(1)}%`}</b></div>
      <div className="text-[11px] text-slate-500">
        Median adverse {percent(summary.medianAdverseMovePercent)} · favorable {percent(summary.medianFavorableMovePercent)}
      </div>
      {(summary.pendingSignals > 0 || summary.unavailableSignals > 0) && (
        <div className="text-[11px] text-slate-500">
          {summary.pendingSignals} pending · {summary.unavailableSignals} unavailable
        </div>
      )}
    </div>
  );
}

function CohortRow({ cohort }: { cohort: EvidenceCohortSummary }) {
  return (
    <tr className="border-b border-slate-100 align-top">
      <td className="min-w-[220px] px-3 py-3">
        <div className="font-bold text-slate-900">{SURFACE[cohort.surface]} · {HORIZON[cohort.horizon]}</div>
        <div className="mt-1 text-xs text-slate-600">{STATUS[cohort.statusKey] ?? cohort.statusKey}</div>
        <div className="mt-1 text-[11px] text-slate-500">Breadth {BREADTH[cohort.breadthBand]} · {cohort.sourceId}</div>
        <div className="mt-1 text-[11px] text-slate-400">{cohort.signals} recorded signal instances</div>
      </td>
      {([5, 20, 60] as const).map((sessions) => (
        <td key={sessions} className="px-3 py-3">
          <OutcomeCell summary={cohort.milestones[sessions]} />
        </td>
      ))}
    </tr>
  );
}

function PickOutcomeCell({
  outcome,
  sessions,
}: {
  outcome: EvidencePickHistoryRow["outcomes"][EvidenceMilestoneSessions];
  sessions: EvidenceMilestoneSessions;
}) {
  if (outcome.state === "pending") {
    return (
      <div className="min-w-[175px] text-xs text-slate-500">
        Awaiting closes · {outcome.observedSessions}/{sessions} observed
      </div>
    );
  }
  if (outcome.state === "unavailable") {
    return (
      <div className="min-w-[175px] space-y-1 text-xs text-amber-800">
        <div className="font-bold">Unavailable</div>
        <div>{outcome.reason}</div>
      </div>
    );
  }
  return (
    <div className="min-w-[175px] space-y-1 text-xs">
      <div>Close return after cost estimate <b>{percent(outcome.costAdjustedReturnPercent)}</b></div>
      <div>Excess vs Nifty <b>{percent(outcome.excessReturnPercent)}</b></div>
      <div className="text-[11px] text-slate-500">
        Adverse {percent(outcome.maxAdverseMovePercent)} · favorable {percent(outcome.maxFavorableMovePercent)}
      </div>
      <div className="text-[11px] text-slate-400">Through {dates(outcome.asOfSessionDate)}</div>
    </div>
  );
}

function PickHistoryRow({ pick }: { pick: EvidencePickHistoryRow }) {
  const plan = [
    pick.levels.entry != null ? `Buy ${formatPrice(pick.levels.entry)}` : "",
    pick.levels.stop != null ? `Stop ${formatPrice(pick.levels.stop)}` : "",
    pick.levels.target1 != null ? `T1 ${formatPrice(pick.levels.target1)}` : "",
    pick.levels.target2 != null ? `T2 ${formatPrice(pick.levels.target2)}` : "",
  ].filter(Boolean);
  return (
    <tr className="border-b border-slate-100 align-top">
      <td className="min-w-[220px] px-3 py-3">
        <div className="font-bold text-slate-900">{pick.symbol}{pick.rank != null ? ` · Pick #${pick.rank}` : ""}</div>
        <div className="text-xs text-slate-600">{pick.name}</div>
        <div className="mt-1 text-xs font-semibold text-slate-700">{pick.statusLabel || STATUS[pick.statusKey ?? ""] || "Status unavailable"}</div>
        {pick.statusReason && <div className="mt-1 line-clamp-3 text-[11px] text-slate-500">{pick.statusReason}</div>}
        <div className="mt-1 text-[11px] text-slate-400">
          {dates(pick.sessionDate)} · {pick.breadthPercent == null ? "Breadth unavailable" : `Breadth ${pick.breadthPercent.toFixed(1)}%`} · {pick.sourceId}
        </div>
      </td>
      <td className="min-w-[190px] px-3 py-3 text-xs">
        <div>Signal close <b>₹{formatPrice(pick.entryClose)}</b></div>
        {plan.length ? <div className="mt-1 leading-5">{plan.join(" · ")}</div> : <div className="mt-1 text-slate-500">No plan levels published</div>}
      </td>
      {([5, 20, 60] as const).map((sessions) => (
        <td key={sessions} className="px-3 py-3">
          <PickOutcomeCell outcome={pick.outcomes[sessions]} sessions={sessions} />
        </td>
      ))}
    </tr>
  );
}

export function ResearchScorecardPage() {
  const [report, setReport] = useState<ResearchEvidenceReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      setLoading(true);
      try {
        const response = await fetch("/api/user/research-scorecard", { cache: "no-store", signal: controller.signal });
        const body = await response.json() as ResearchEvidenceReport & { error?: string };
        if (!response.ok) throw new Error(body.error ?? `Scorecard could not load (${response.status}).`);
        if (!controller.signal.aborted) {
          setReport(body);
          setError(null);
        }
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Research scorecard is unavailable.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    void load();
    return () => controller.abort();
  }, [refresh]);

  return (
    <AppShell current="scorecard">
      <div className="mx-auto max-w-[1440px] space-y-5 p-4 lg:p-6">
        <WorkspaceFrame>
          <WorkspaceHero
            eyebrow="Evidence, not a recommendation"
            title="Research scorecard"
            icon="breadth"
            description="Track the completed-session research calls and daily Traders Adda Picks the app actually displayed, then compare their later close-based outcomes."
            action={<button type="button" onClick={() => setRefresh((value) => value + 1)} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">Refresh</button>}
          />
          <div className="border-b border-border px-6 py-4 text-xs leading-5 text-slate-600">
            <p>
              Scope: the Top 10 research list, up to five qualifying ideas per horizon, and the actual daily Traders Adda Picks list. Only fresh, quality-checked completed scans are recorded; live, simulated, stale, or incomplete scans are excluded. This is a selected research sample, not the whole market or a strategy backtest.
            </p>
            <p className="mt-2">
              Returns start at the verified signal-session close (the displayed Pick price must match that close). Pick outcomes measure subsequent market movement, not whether its plan entry, stop, or targets would have filled. The cost estimate subtracts 0.25% per side (0.50% round trip); it excludes slippage, taxes, dividends, and actual entry/exit rules. Daily highs/lows measure movement, not fills. Repeated calls for the same symbol are de-overlapped by each outcome window; samples still are not statistically independent.
            </p>
            <p className="mt-2 font-semibold text-amber-800">
              Breadth bands are descriptive, not extra trading gates. Results do not change Today’s Picks, trading rules, or plan status. At least {EVIDENCE_MIN_SAMPLE} non-overlapping samples are required before a cohort is labeled as having reached the sample threshold.
            </p>
          </div>
        </WorkspaceFrame>

        {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}{report ? " The last loaded scorecard remains visible and may be stale." : ""}</p>}
        {loading && !report && <LoadingState message="Loading completed-session research evidence…" />}
        {!loading && !error && report && report.includedSignals === 0 && (
          <WorkspaceFrame>
            <EmptyState title="No completed research evidence recorded yet">
              Evidence capture starts after a fresh, quality-checked NSE close. The scheduled scan records eligible research calls and the actual daily Picks automatically; no manual plans or orders are needed.
            </EmptyState>
          </WorkspaceFrame>
        )}
        {report && report.includedSignals > 0 && (
          <>
            <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {[
                ["Captured calls", report.totalCapturedSignals.toLocaleString("en-IN")],
                ["Session coverage", `${dates(report.firstSessionDate)} – ${dates(report.latestSessionDate)}`],
                ["Outcome prices observed through", dates(report.asOfSessionDate)],
                ["Data sources", report.sources.join(", ") || "Unavailable"],
              ].map(([label, value]) => (
                <article key={label} className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="text-xs text-slate-500">{label}</div>
                  <div className="mt-1 break-words text-sm font-extrabold text-slate-900">{value}</div>
                </article>
              ))}
            </section>
            {report.truncated && <p className="text-xs text-amber-800">Showing the latest {report.includedSignals.toLocaleString("en-IN")} records of {report.totalCapturedSignals.toLocaleString("en-IN")}; summaries use this recent window.</p>}
            <WorkspaceFrame>
              {report.cohorts.length === 0 ? (
                <EmptyState title="Outcomes are still maturing">Recorded calls will appear here after their 5-, 20-, or 60-session windows complete.</EmptyState>
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full text-left">
                    <thead>
                      <tr className="border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wide text-slate-400">
                        <th className="min-w-[220px] px-3 py-2">Signal cohort</th>
                        <th className="min-w-[190px] px-3 py-2">5 sessions</th>
                        <th className="min-w-[190px] px-3 py-2">20 sessions</th>
                        <th className="min-w-[190px] px-3 py-2">60 sessions</th>
                      </tr>
                    </thead>
                    <tbody>{report.cohorts.map((cohort) => (
                      <CohortRow key={`${cohort.surface}|${cohort.horizon}|${cohort.breadthBand}|${cohort.statusKey}|${cohort.sourceId}`} cohort={cohort} />
                    ))}</tbody>
                  </table>
                </div>
              )}
            </WorkspaceFrame>
            <WorkspaceFrame>
              <div className="border-b border-border px-6 py-4">
                <h2 className="text-sm font-extrabold text-slate-900">Individual Pick follow-through</h2>
                <p className="mt-1 text-xs leading-5 text-slate-600">
                  Frozen daily Picks, their original plan levels, and close-to-close movement after 5, 20, and 60 completed sessions. These outcomes do not simulate plan fills.
                </p>
              </div>
              {report.pickHistory.length === 0 ? (
                <div className="px-6 py-8 text-center text-sm text-slate-600">
                  No individual Pick records yet. They appear after a fresh, quality-checked after-close scan captures the app’s Picks.
                </div>
              ) : (
                <>
                  {report.pickHistoryTruncated && (
                    <p className="px-6 pt-4 text-xs text-amber-800">
                      Older Pick records may be omitted by the 100-row history limit or the scorecard’s overall evidence window.
                    </p>
                  )}
                  <div className="overflow-x-auto">
                    <table className="min-w-full text-left">
                      <thead>
                        <tr className="border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wide text-slate-400">
                          <th className="min-w-[220px] px-3 py-2">Pick as recorded</th>
                          <th className="min-w-[190px] px-3 py-2">Signal close · plan levels</th>
                          <th className="min-w-[175px] px-3 py-2">5 sessions</th>
                          <th className="min-w-[175px] px-3 py-2">20 sessions</th>
                          <th className="min-w-[175px] px-3 py-2">60 sessions</th>
                        </tr>
                      </thead>
                      <tbody>{report.pickHistory.map((pick) => <PickHistoryRow key={pick.id} pick={pick} />)}</tbody>
                    </table>
                  </div>
                </>
              )}
            </WorkspaceFrame>
          </>
        )}
      </div>
    </AppShell>
  );
}
