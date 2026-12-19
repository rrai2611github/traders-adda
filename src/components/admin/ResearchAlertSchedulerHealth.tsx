"use client";

import { useEffect, useState } from "react";
import type { ResearchAlertSchedulerHealth, ResearchAlertSchedulerRunStatus } from "@/lib/market/researchAlertSchedulerHealth";

function statusLabel(status: ResearchAlertSchedulerRunStatus): string {
  switch (status) {
    case "waiting": return "Waiting";
    case "running": return "Running";
    case "completed": return "Completed";
    case "retrying": return "Retry scheduled";
    case "skipped": return "Skipped";
    case "failed": return "Failed";
  }
}

function statusStyle(status: ResearchAlertSchedulerRunStatus): string {
  if (status === "completed") return "bg-emerald-50 text-emerald-800";
  if (status === "running") return "bg-blue-50 text-blue-800";
  if (status === "retrying" || status === "failed") return "bg-rose-50 text-rose-800";
  return "bg-amber-50 text-amber-800";
}

function formatIst(value: string | null): string {
  if (!value) return "Not yet recorded";
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(new Date(value));
}

export function ResearchAlertSchedulerHealth() {
  const [health, setHealth] = useState<ResearchAlertSchedulerHealth | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const response = await fetch("/api/admin/research-alert-scheduler", { cache: "no-store" });
        const result = await response.json() as ResearchAlertSchedulerHealth & { error?: string };
        if (!response.ok) throw new Error(result.error ?? `Could not load scheduler health (${response.status}).`);
        if (active) {
          setHealth(result);
          setError("");
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load scheduler health.");
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    const timer = setInterval(() => void load(), 60_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [refreshKey]);

  return (
    <section aria-label="Research alert scheduler health" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-black text-slate-900">Research-alert scheduler</h2>
          <p className="mt-1 text-xs text-slate-500">Post-close account evaluation status. This job only creates private in-app alerts.</p>
        </div>
        <button
          type="button"
          onClick={() => { setLoading(true); setRefreshKey((key) => key + 1); }}
          className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700"
        >
          Check now
        </button>
      </div>
      {error && <p role="alert" className="mt-4 rounded-lg bg-rose-50 p-3 text-sm font-semibold text-rose-800">{error}</p>}
      {loading && !health ? (
        <p className="mt-4 text-sm text-slate-500">Checking scheduler status…</p>
      ) : health && (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${statusStyle(health.status)}`}>
              {statusLabel(health.status)}
            </span>
            <p className="text-sm font-semibold text-slate-800">{health.message}</p>
          </div>
          <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-xl bg-slate-50 p-3">
              <dt className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Latest session</dt>
              <dd className="mt-1 text-sm font-semibold text-slate-800">{health.sessionDateKey ?? "Not yet recorded"}</dd>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <dt className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Last attempt</dt>
              <dd className="mt-1 text-sm font-semibold text-slate-800">{formatIst(health.lastAttemptAt)}</dd>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <dt className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Last successful session</dt>
              <dd className="mt-1 text-sm font-semibold text-slate-800">
                {health.lastSuccessfulSessionDateKey ?? "Not yet recorded"}
                {health.lastSuccessfulAt ? ` · ${formatIst(health.lastSuccessfulAt)}` : ""}
              </dd>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <dt className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Accounts evaluated</dt>
              <dd className="mt-1 text-sm font-semibold text-slate-800">
                {health.evaluatedAccounts === null || health.configuredAccounts === null
                  ? "Not available"
                  : `${health.evaluatedAccounts} / ${health.configuredAccounts}`}
              </dd>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <dt className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Account failures</dt>
              <dd className={`mt-1 text-sm font-semibold ${health.failedAccounts ? "text-rose-700" : "text-slate-800"}`}>
                {health.failedAccounts ?? "Not available"}
                {health.retryAt ? ` · next retry ${formatIst(health.retryAt)}` : ""}
              </dd>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <dt className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Scan completed</dt>
              <dd className="mt-1 text-sm font-semibold text-slate-800">{formatIst(health.snapshotCompletedAt)}</dd>
            </div>
          </dl>
          <p className="mt-3 text-[11px] text-slate-400">
            Status is stored on the server and refreshes automatically every minute. Account identifiers are not displayed.
          </p>
        </>
      )}
    </section>
  );
}
