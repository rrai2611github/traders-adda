"use client";

import { useEffect, useMemo, useState } from "react";
import { AppShell } from "./AppShell";
import { WorkspaceFrame, WorkspaceHero } from "./WorkspaceShell";
import { usePlans } from "@/hooks/usePlans";
import { PLAN_STATUS_LABEL, isOpenPlanStatus, type PlanStatus, type UserPlan } from "@/lib/plans/plans";
import type { PlanAlertPreferences, UserPlanAlert } from "@/lib/plans/planAlerts";
import { formatPrice } from "@/lib/format";
import { StockSymbolButton } from "./StockDetailContext";

const inr = (v: number | null) => v == null ? "—" : `₹${formatPrice(v)}`;
const when = (ts: number | null) => ts
  ? new Date(ts).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
  : "—";

const STATUS_TONE: Record<PlanStatus, string> = {
  watching: "bg-slate-100 text-slate-700 border-slate-200",
  triggered: "bg-amber-50 text-amber-800 border-amber-200",
  active: "bg-sky-50 text-sky-800 border-sky-200",
  hit_t1: "bg-emerald-50 text-emerald-800 border-emerald-200",
  hit_t2: "bg-emerald-100 text-emerald-900 border-emerald-300",
  stopped: "bg-rose-50 text-rose-700 border-rose-200",
  invalidated: "bg-rose-50 text-rose-700 border-rose-200",
  closed: "bg-slate-100 text-slate-600 border-slate-200",
  expired: "bg-slate-100 text-slate-500 border-slate-200",
};

function StatusPill({ status }: { status: PlanStatus }) {
  return <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${STATUS_TONE[status]}`}>{PLAN_STATUS_LABEL[status]}</span>;
}

function signedPercent(value: number | null) {
  return value == null ? "N/A" : `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
}

function PlanReview({ plan }: { plan: UserPlan }) {
  const snapshot = plan.analysisSnapshot;
  if (!snapshot) {
    return <p className="mt-1 text-[11px] text-slate-500">No frozen analysis snapshot was saved with this plan.</p>;
  }
  const review = plan.outcomeReview;
  return (
    <details className="mt-2 max-w-2xl rounded-lg border border-slate-200 bg-slate-50 p-2.5">
      <summary className="cursor-pointer text-[11px] font-bold text-slate-700">Saved analysis &amp; outcome review</summary>
      <div className="mt-2 space-y-2 text-[11px] leading-4 text-slate-600">
        <p>
          Captured {when(snapshot.capturedAt)} · data as of {when(snapshot.asOf)} · {snapshot.dataSourceId}
          {snapshot.provisional ? " · forming-session snapshot" : ""}
        </p>
        <p>
          Saved price {inr(snapshot.inputs.close)} · breadth {snapshot.marketBreadthPercent == null ? "N/A" : `${snapshot.marketBreadthPercent}%`}
          {snapshot.sizing ? ` · ${snapshot.sizing.quantity} shares · planned risk ${inr(snapshot.sizing.maxLoss)}` : " · position size unavailable"}
        </p>
        {!review ? (
          <p>Completed price history is not available for an outcome review yet.</p>
        ) : (
          <>
            {review.stale && <p className="font-semibold text-amber-700">History may be stale; refresh the market data before relying on this review.</p>}
            <p>Market movement from the saved price, not actual trade returns. Daily highs/lows show level touches, not fills.</p>
            <div className="grid gap-1 sm:grid-cols-3">
              {review.milestones.map((milestone) => (
                <div key={milestone.sessions} className="rounded-md border border-slate-200 bg-white p-2">
                  <b>{milestone.sessions} sessions</b>
                  {milestone.state === "unavailable" ? <div>History unavailable</div> : milestone.state === "pending" ? (
                    <div>Pending · {milestone.observedSessions}/{milestone.sessions} closes</div>
                  ) : (
                    <>
                      <div>Stock {signedPercent(milestone.stockReturnPercent)}</div>
                      <div>vs Nifty {signedPercent(milestone.benchmarkReturnPercent)} · relative {signedPercent(milestone.relativeReturnPercent)}</div>
                      {milestone.levelTouches && (
                        <div className="mt-1 text-slate-500">
                          Touched: {[
                            milestone.levelTouches.entry ? "entry" : "",
                            milestone.levelTouches.stop ? "stop" : "",
                            milestone.levelTouches.target1 ? "T1" : "",
                            milestone.levelTouches.target2 ? "T2" : "",
                          ].filter(Boolean).join(", ") || "none"}
                          {milestone.levelTouches.ambiguousSameSession ? " · stop/target same session; order unknown" : ""}
                        </div>
                      )}
                    </>
                  )}
                </div>
              ))}
            </div>
            <p>Review data as of {review.latestCompletedSessionDate ?? "N/A"}.</p>
          </>
        )}
      </div>
    </details>
  );
}

function PlanRow({ plan, onStatus, onDelete }: { plan: UserPlan; onStatus: (id: number, status: PlanStatus) => void; onDelete: (id: number) => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <tr className="border-b border-slate-100 align-top">
      <td className="px-3 py-3">
        <StockSymbolButton symbol={plan.symbol} className="text-left font-black text-slate-900 hover:text-slate-700" />
        <div className="mt-0.5 text-[11px] text-slate-500">{plan.name || plan.symbol} · {plan.horizon}</div>
        <div className="mt-0.5 text-[10px] text-slate-400">Source: {plan.source === "app-primary-plan" ? "Primary app plan" : plan.source || "Manual"}</div>
        {plan.note ? <div className="mt-1 max-w-xs text-[11px] leading-4 text-slate-500">{plan.note}</div> : null}
        <PlanReview plan={plan} />
      </td>
      <td className="px-3 py-3"><StatusPill status={plan.status} />
        {plan.statusNote ? <div className="mt-1 max-w-[220px] text-[11px] leading-4 text-slate-500">{plan.statusNote}</div> : null}
      </td>
      <td className="px-3 py-3 font-mono text-xs text-slate-800">{inr(plan.triggerPrice)}</td>
      <td className="px-3 py-3 font-mono text-xs text-rose-700">{inr(plan.stopPrice)}</td>
      <td className="px-3 py-3 font-mono text-xs text-emerald-700">{inr(plan.target1Price)}</td>
      <td className="px-3 py-3 font-mono text-xs text-emerald-700">{inr(plan.target2Price)}</td>
      <td className="px-3 py-3 text-xs text-slate-600">{inr(plan.lastEvaluatedPrice)}<div className="text-[11px] text-slate-400">{when(plan.lastEvaluatedAt)}</div></td>
      <td className="px-3 py-3 text-xs text-slate-700">{plan.quantity == null ? "—" : `${plan.quantity} shares`}<div className="text-[11px] text-slate-400">Risk {inr(plan.riskAmount)}</div></td>
      <td className="px-3 py-3 text-xs text-slate-500">{when(plan.updatedAt)}</td>
      <td className="px-3 py-3">
        <div className="flex flex-wrap gap-1.5">
          {plan.status === "watching" && <button disabled={busy} onClick={() => { setBusy(true); Promise.resolve(onStatus(plan.id, "active")).finally(()=>setBusy(false)); }} className="rounded-md border border-slate-200 px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Mark active</button>}
          {isOpenPlanStatus(plan.status) && <button disabled={busy} onClick={() => { setBusy(true); Promise.resolve(onStatus(plan.id, "closed")).finally(()=>setBusy(false)); }} className="rounded-md border border-slate-200 px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Close</button>}
          {isOpenPlanStatus(plan.status) && <button disabled={busy} onClick={() => { setBusy(true); Promise.resolve(onStatus(plan.id, "invalidated")).finally(()=>setBusy(false)); }} className="rounded-md border border-rose-200 px-2 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50">Invalidate</button>}
          <button disabled={busy} onClick={() => { if (confirm("Delete this plan?")) { setBusy(true); Promise.resolve(onDelete(plan.id)).finally(()=>setBusy(false)); } }} className="rounded-md border border-slate-200 px-2 py-1 text-[10px] font-bold text-slate-500 hover:bg-slate-50 disabled:opacity-50">Delete</button>
        </div>
      </td>
    </tr>
  );
}

function PlanAlertsPanel({
  preferences,
  alerts,
  onPreferences,
  onMarkRead,
}: {
  preferences: PlanAlertPreferences | null;
  alerts: UserPlanAlert[];
  onPreferences: (next: Partial<PlanAlertPreferences>) => Promise<void>;
  onMarkRead: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const unread = alerts.filter((alert) => !alert.readAt).length;
  const inApp = preferences?.inApp ?? true;
  const email = preferences?.email ?? false;

  async function toggle(key: keyof PlanAlertPreferences, value: boolean) {
    setBusy(true);
    try { await onPreferences({ [key]: value }); }
    finally { setBusy(false); }
  }

  return (
    <div className="border-b border-border bg-slate-50/70 px-6 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs font-extrabold uppercase tracking-wide text-slate-700">Status alerts</div>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Trigger, T1, T2, stop and invalidation changes from fresh completed-session closes. No orders are placed.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
          <label className="flex items-center gap-1.5 font-semibold">
            <input type="checkbox" disabled={busy} checked={inApp} onChange={(e) => void toggle("inApp", e.target.checked)} />
            In-app
          </label>
          <label className="flex items-center gap-1.5 font-semibold">
            <input type="checkbox" disabled={busy} checked={email} onChange={(e) => void toggle("email", e.target.checked)} />
            Email my plan changes
          </label>
          {unread > 0 && <button type="button" disabled={busy} onClick={() => void onMarkRead()} className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Mark {unread} read</button>}
        </div>
      </div>
      {email && <p className="mt-1.5 text-[11px] text-emerald-800">Emails are sent only to your verified account address, only for your own saved plans.</p>}
      {inApp && alerts.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {alerts.slice(0, 5).map((alert) => (
            <li key={alert.id} className={`rounded-lg border px-3 py-2 text-[11px] ${alert.readAt ? "border-slate-200 bg-white text-slate-600" : "border-emerald-200 bg-emerald-50 text-emerald-900"}`}>
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill status={alert.toStatus} />
                <b>{alert.title}</b>
                <span className="text-slate-400">{when(Date.parse(alert.readAt ?? alert.createdAt))}</span>
              </div>
              <div className="mt-0.5 leading-4">{alert.detail}</div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function PlansPage() {
  const { plans, preferences, alerts, loading, error, reviewError, refresh, evaluate, setStatus, remove, savePreferences, markAlertsRead } = usePlans();
  const [message, setMessage] = useState("");
  const [evaluating, setEvaluating] = useState(false);

  useEffect(() => { void refresh(); }, [refresh]);

  async function runEvaluate() {
    setEvaluating(true);
    try {
      const result = await evaluate();
      const alertNote = result.alertsRecorded > 0 ? ` ${result.alertsRecorded} status alert(s) recorded.` : "";
      setMessage(result.stale
        ? "No fresh completed-session snapshot is available; plan statuses were not changed."
        : result.evaluatedSymbols > 0
          ? `Checked ${result.evaluatedSymbols} open plan symbol(s) against the completed daily close for ${result.priceSessionDate ?? "the latest session"}. Plans without a close for that session were left unchanged.${alertNote}`
          : `Fresh market data is available, but no open plans had matching quotes; statuses were unchanged.${alertNote}`);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not evaluate plans.");
    } finally {
      setEvaluating(false);
    }
  }

  const openPlans = useMemo(() => plans.filter((p) => isOpenPlanStatus(p.status)), [plans]);
  const closedPlans = useMemo(() => plans.filter((p) => !isOpenPlanStatus(p.status)), [plans]);

  async function handleStatus(id: number, status: PlanStatus) {
    try { await setStatus(id, status, "Updated manually."); setMessage("Plan updated."); }
    catch (e) { setMessage(e instanceof Error ? e.message : "Could not update plan."); }
  }
  async function handleDelete(id: number) {
    try { await remove(id); setMessage("Plan deleted."); }
    catch (e) { setMessage(e instanceof Error ? e.message : "Could not delete plan."); }
  }
  async function handlePreferences(next: Partial<PlanAlertPreferences>) {
    try { await savePreferences(next); setMessage("Alert preferences saved."); }
    catch (e) { setMessage(e instanceof Error ? e.message : "Could not save alert preferences."); }
  }
  async function handleMarkRead() {
    try { await markAlertsRead(); }
    catch (e) { setMessage(e instanceof Error ? e.message : "Could not mark alerts as read."); }
  }

  return (
    <AppShell current="plans">
      <WorkspaceFrame>
        <WorkspaceHero
          eyebrow="My plans"
          title="My Plans"
          description="Saved trade plans with trigger, invalidation and target levels. Use this as a personal checklist, not investment advice."
          icon="journal"
          action={<div className="flex gap-2"><button type="button" disabled={evaluating} onClick={() => void runEvaluate()} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50">{evaluating ? "Checking..." : "Check prices now"}</button><button type="button" onClick={() => void refresh()} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">Refresh</button></div>}
        />

        <div className="border-b border-border px-6 py-4 text-sm text-slate-600">
          <div className="flex flex-wrap gap-4">
            <span><b className="text-slate-900">{openPlans.length}</b> open</span>
            <span><b className="text-slate-900">{closedPlans.length}</b> closed</span>
            <span className="text-slate-400">Open plans are checked after fresh completed NSE sessions and on request, using daily closes. Stale or forming-session prices never create alerts. No orders are placed.</span>
          </div>
          {message && <p className="mt-2 text-xs font-semibold text-slate-700">{message}</p>}
          {error && <p className="mt-2 text-xs font-semibold text-rose-700">{error}</p>}
          {reviewError && <p className="mt-2 text-xs font-semibold text-amber-700">Outcome review unavailable: {reviewError}</p>}
        </div>

        <PlanAlertsPanel preferences={preferences} alerts={alerts} onPreferences={handlePreferences} onMarkRead={handleMarkRead} />

        <div className="overflow-x-auto px-6 py-5">
          {loading ? <p className="text-sm text-slate-500">Loading plans…</p> : error ? (
            <p role="alert" className="text-sm text-rose-700">{error}</p>
          ) : plans.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-6 text-sm text-slate-600">
              No plans yet. Open any stock, go to <b>Trade plan</b>, and click <b>Save to My Plans</b>.
            </div>
          ) : (
            <table className="min-w-full text-left">
              <thead>
                <tr className="border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wide text-slate-400">
                  <th className="px-3 py-2">Stock</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Trigger</th>
                  <th className="px-3 py-2">Stop</th>
                  <th className="px-3 py-2">T1</th>
                  <th className="px-3 py-2">T2</th>
                  <th className="px-3 py-2">Last price</th>
                  <th className="px-3 py-2">Size / risk</th>
                  <th className="px-3 py-2">Updated</th>
                  <th className="px-3 py-2">Actions</th>
                </tr>
              </thead>
              <tbody>
                {plans.map((plan) => <PlanRow key={plan.id} plan={plan} onStatus={(id, status) => void handleStatus(id, status)} onDelete={(id) => void handleDelete(id)} />)}
              </tbody>
            </table>
          )}
        </div>
      </WorkspaceFrame>
    </AppShell>
  );
}
