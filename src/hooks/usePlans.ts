"use client";

import { useCallback, useState } from "react";
import type { UserPlan } from "@/lib/plans/plans";
import type { PlanAlertPreferences, UserPlanAlert } from "@/lib/plans/planAlerts";

export function usePlans() {
  const [plans, setPlans] = useState<UserPlan[]>([]);
  const [preferences, setPreferences] = useState<PlanAlertPreferences | null>(null);
  const [alerts, setAlerts] = useState<UserPlanAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/user/plans", { cache: "no-store" });
      const data = await res.json() as {
        plans?: UserPlan[];
        preferences?: PlanAlertPreferences | null;
        alerts?: UserPlanAlert[];
        error?: string;
        outcomeReviewError?: string;
      };
      if (!res.ok) throw new Error(data.error ?? `Could not load plans (${res.status}).`);
      setPlans(Array.isArray(data.plans) ? data.plans : []);
      setPreferences(data.preferences ?? null);
      setAlerts(Array.isArray(data.alerts) ? data.alerts : []);
      setReviewError(data.outcomeReviewError ?? null);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load plans.");
    } finally {
      setLoading(false);
    }
  }, []);

  const setStatus = useCallback(async (id: number, status: string, note = "") => {
    const res = await fetch("/api/user/plans", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "status", id, status, note }) });
    const data = await res.json() as { plan?: UserPlan; error?: string };
    if (!res.ok || !data.plan) throw new Error(data.error ?? "Could not update plan.");
    setPlans((prev) => prev.map((p) => p.id === id ? data.plan! : p));
    await refresh();
    return data.plan;
  }, [refresh]);

  const remove = useCallback(async (id: number) => {
    const res = await fetch("/api/user/plans", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "delete", id }) });
    const data = await res.json() as { ok?: boolean; error?: string };
    if (!res.ok || data.ok !== true) throw new Error(data.error ?? "Could not delete plan.");
    setPlans((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const evaluate = useCallback(async () => {
    const res = await fetch("/api/user/plans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "evaluate" }),
    });
    const data = await res.json() as { plans?: UserPlan[]; evaluatedSymbols?: number; stale?: boolean; asOf?: number | null; priceSessionDate?: string | null; alertsRecorded?: number; error?: string };
    if (!res.ok) throw new Error(data.error ?? `Could not evaluate plans (${res.status}).`);
    if (Array.isArray(data.plans)) setPlans(data.plans);
    await refresh();
    return { evaluatedSymbols: data.evaluatedSymbols ?? 0, stale: !!data.stale, asOf: data.asOf ?? null, priceSessionDate: data.priceSessionDate ?? null, alertsRecorded: data.alertsRecorded ?? 0 };
  }, [refresh]);

  const savePreferences = useCallback(async (next: Partial<PlanAlertPreferences>) => {
    const res = await fetch("/api/user/plans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "preferences", preferences: next }),
    });
    const data = await res.json() as { preferences?: PlanAlertPreferences; error?: string };
    if (!res.ok || !data.preferences) throw new Error(data.error ?? "Could not save alert preferences.");
    setPreferences(data.preferences);
    await refresh();
    return data.preferences;
  }, [refresh]);

  const markAlertsRead = useCallback(async () => {
    const res = await fetch("/api/user/plans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "markAlertsRead" }),
    });
    const data = await res.json() as { marked?: number; error?: string };
    if (!res.ok) throw new Error(data.error ?? "Could not mark alerts as read.");
    await refresh();
    return data.marked ?? 0;
  }, [refresh]);

  return { plans, preferences, alerts, loading, error, reviewError, refresh, evaluate, setStatus, remove, savePreferences, markAlertsRead };
}
