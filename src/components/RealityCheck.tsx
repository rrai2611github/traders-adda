"use client";

import { useEffect, useRef, useState } from "react";
import { jobResponseError, REALITY_SCENARIOS, realityVerdict, scenarioSettings, type RealityRow } from "@/lib/backtest/reality";
import type { BacktestResult } from "@/lib/backtest/types";

type Job = { status: "running"; id: string; message: string } | { status: "failed"; id: string; error: string } | { status: "done"; id: string; result: BacktestResult };

const money = (v: number) => (Math.abs(v) >= 1e7 ? `₹${(v / 1e7).toFixed(2)} Cr` : Math.abs(v) >= 1e5 ? `₹${(v / 1e5).toFixed(1)} L` : `₹${Math.round(v).toLocaleString("en-IN")}`);
const pct = (v: number | null) => (v == null ? "—" : `${v.toFixed(0)}%`);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function isJob(value: unknown): value is Job {
  if (!value || typeof value !== "object") return false;
  const job = value as Record<string, unknown>;
  const hasId = typeof job.id === "string";
  if (job.status === "running") return hasId && typeof job.message === "string";
  if (job.status === "failed") return hasId && typeof job.error === "string";
  if (job.status === "done") return hasId && !!job.result && typeof job.result === "object" && "stats" in job.result;
  return false;
}

/** Read a job response once: a rejected request is an error, never a result with missing figures. */
async function readJob(res: Response): Promise<Job> {
  let payload: unknown;
  try {
    payload = await res.json();
  } catch {
    throw new Error("The server returned an unreadable response. Try again.");
  }
  if (!res.ok) throw new Error(jobResponseError(payload, res.status));
  if (!isJob(payload)) throw new Error("The server returned an unexpected response. Try again.");
  return payload;
}

/** Runs one backtest through the app's own job API and waits for it. */
async function runJob(settings: unknown, alive: () => boolean): Promise<BacktestResult> {
  const first = await fetch("/api/backtest", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(settings),
  });
  let job = await readJob(first);
  while (job.status === "running") {
    await sleep(1500);
    if (!alive()) throw new Error("stopped");
    job = await readJob(await fetch(`/api/backtest?id=${job.id}`, { cache: "no-store" }));
  }
  if (job.status !== "done" || !job.result.stats) throw new Error("The check finished without figures. Try again.");
  return job.result;
}

const TONE = {
  good: "border-up/30 bg-up/5 text-up",
  warn: "border-warn/30 bg-warn/5 text-warn",
  bad: "border-down/30 bg-down/5 text-down",
} as const;

/**
 * "How much of this result survives the real world?": reruns the same rules with worse fills and some stops gapping through, and sets the
 * answers beside the test. The test assumes every fill is exact and no stop ever gaps, which a real account never gets.
 */
export function RealityCheck({ result }: { result: BacktestResult }) {
  const [state, setState] = useState<{ phase: "idle" | "running" | "done" | "failed"; step?: string; rows?: RealityRow[]; error?: string }>({ phase: "idle" });
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const run = async () => {
    setState({ phase: "running", step: "starting" });
    const rows: RealityRow[] = [];
    try {
      for (const scenario of REALITY_SCENARIOS) {
        setState({ phase: "running", step: `${scenario.name} (${rows.length + 1} of ${REALITY_SCENARIOS.length})` });
        const r = await runJob(scenarioSettings(result.settings, scenario), () => alive.current);
        rows.push({ scenario, stats: r.stats });
      }
      if (alive.current) setState({ phase: "done", rows });
    } catch (error) {
      if (alive.current) setState({ phase: "failed", error: error instanceof Error ? error.message : "Could not run the check." });
    }
  };

  const s = result.stats;
  const verdict = state.phase === "done" && state.rows ? realityVerdict(s, state.rows) : null;
  return (
    <section className="surface-card overflow-hidden" aria-label="Reality check">
      <div className="surface-card-header">
        <div className="min-w-0">
          <p className="section-eyebrow">Stress test · research only</p>
          <h3 className="mt-1 text-lg font-extrabold text-foreground">How much survives real trading?</h3>
          <p className="section-copy mt-1 max-w-3xl">
            A backtest assumes every fill is exact and no stop ever gaps. Real accounts get worse fills and the odd bad-news gap. This reruns the same rules with those harms added (about {REALITY_SCENARIOS.length} runs, a minute or so).
          </p>
        </div>
        <button type="button" onClick={() => void run()} disabled={state.phase === "running"} className="btn-gold h-10 shrink-0 rounded-xl px-4 text-xs">
          {state.phase === "running" ? "Running…" : state.phase === "done" ? "Run again" : "Run the reality check"}
        </button>
      </div>
      <div className="space-y-3 p-4">
        {state.phase === "running" && (
          <p role="status" className="flex items-center gap-2 text-xs font-semibold text-muted">
            <span className="h-2 w-2 rounded-full bg-gold pulse-dot" aria-hidden />
            Running: {state.step}…
          </p>
        )}
        {state.phase === "failed" && <p role="alert" className="ui-note border-down/30 bg-down/5 text-down text-xs font-bold">{state.error}</p>}
        {state.phase === "done" && state.rows && verdict && (
          <>
            <p className={`rounded-xl border px-3 py-2 text-xs font-bold ${TONE[verdict.tone]}`}>{verdict.text}</p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-xs">
                <thead className="text-[10px] font-bold uppercase tracking-[0.08em] text-muted">
                  <tr><th className="py-1 pr-3">Case</th><th className="py-1 pr-3">Profit</th><th className="py-1 pr-3">Yearly</th><th className="py-1 pr-3">Worst drop</th><th className="py-1">Average trade</th></tr>
                </thead>
                <tbody>
                  <tr className="border-t border-border">
                    <td className="py-1.5 pr-3 font-bold text-foreground">The test as it is</td>
                    <td className="py-1.5 pr-3 font-mono">{money(s.totalProfit)}</td>
                    <td className="py-1.5 pr-3 font-mono">{pct(s.cagrPercent)}</td>
                    <td className="py-1.5 pr-3 font-mono">{pct(s.maxDrawdownPercent)}</td>
                    <td className="py-1.5 font-mono">{s.avgR == null ? "—" : `${s.avgR.toFixed(2)}R`}</td>
                  </tr>
                  {state.rows.map((r) => (
                    <tr key={r.scenario.key} className="border-t border-border">
                      <td className="py-1.5 pr-3">
                        <div className="font-bold text-foreground">{r.scenario.name}</div>
                        <div className="text-[11px] text-muted">{r.scenario.detail}</div>
                      </td>
                      <td className={`py-1.5 pr-3 font-mono font-bold ${r.stats.totalProfit >= 0 ? "text-up" : "text-down"}`}>{money(r.stats.totalProfit)}</td>
                      <td className="py-1.5 pr-3 font-mono">{pct(r.stats.cagrPercent)}</td>
                      <td className="py-1.5 pr-3 font-mono">{pct(r.stats.maxDrawdownPercent)}</td>
                      <td className="py-1.5 font-mono">{r.stats.avgR == null ? "—" : `${r.stats.avgR.toFixed(2)}R`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="ui-note text-[11px] leading-5 text-muted">
              Which stops gap is chosen at random with a fixed seed, so another seed gives a slightly different answer. It does not model delisted stocks, which this history does not contain either. This is a research check, not a forecast or a trade instruction.
            </p>
          </>
        )}
      </div>
    </section>
  );
}
