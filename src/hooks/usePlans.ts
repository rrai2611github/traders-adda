"use client";

import { useCallback, useState } from "react";
import type { UserPlan } from "@/lib/plans/plans";

export function usePlans() {
  const [plans, setPlans] = useState<UserPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/user/plans", { cache: "no-store" });
      const data = await res.json() as { plans?: UserPlan[]; error?: string; outcomeReviewError?: string };
      if (!res.ok) throw new Error(data.error ?? `Could not load plans (${res.status}).`);
      setPlans(Array.isArray(data.plans) ? data.plans : []);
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
    return data.plan;
  }, []);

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
    const data = await res.json() as { plans?: UserPlan[]; evaluatedSymbols?: number; stale?: boolean; asOf?: number | null; priceSessionDate?: string | null; error?: string };
    if (!res.ok) throw new Error(data.error ?? `Could not evaluate plans (${res.status}).`);
    if (Array.isArray(data.plans)) setPlans(data.plans);
    return { evaluatedSymbols: data.evaluatedSymbols ?? 0, stale: !!data.stale, asOf: data.asOf ?? null, priceSessionDate: data.priceSessionDate ?? null };
  }, []);

  return { plans, loading, error, reviewError, refresh, evaluate, setStatus, remove };
}
