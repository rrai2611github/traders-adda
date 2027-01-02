import { requireAuthDb } from "../auth-db.ts";
import { getFreshUniverseSnapshot, type UniverseSnapshot } from "../market/universeSnapshot.ts";
import { expectedLastCompletedSessionDate, latestCompletedSessionDate } from "./outcomes.ts";
import { isOpenPlanStatus, type UserPlan } from "./plans.ts";
import { deliverPendingPlanAlertEmails } from "./planAlertServer.ts";
import {
  attachOutcomeReviews,
  closeForSession,
  evaluateUserPlansWithAlerts,
  listUserPlans,
  type PlanDb,
} from "./planEvaluation.ts";

export {
  attachOutcomeReviews,
  closeForSession,
  createUserPlan,
  deleteUserPlan,
  evaluateActiveUserPlansFromSnapshot,
  evaluateUserPlans,
  evaluateUserPlansWithAlerts,
  listUserPlans,
  setUserPlanStatus,
  type PlanDb,
  type PlanEvaluationSnapshot,
  type PlanMonitoringBatchStatus,
} from "./planEvaluation.ts";

export async function evaluateUserPlansFromMarket(
  userId: string,
  now = Date.now(),
  db: PlanDb = requireAuthDb(),
): Promise<{ plans: UserPlan[]; evaluatedSymbols: number; stale: boolean; asOf: number | null; priceSessionDate: string | null; alertsRecorded: number }> {
  const plans = await listUserPlans(userId, db);
  const open = plans.filter((p) => isOpenPlanStatus(p.status));

  const state = await getFreshUniverseSnapshot();
  if (state.status !== "ready" || state.snapshot.providerId === "mock") {
    return { plans, evaluatedSymbols: 0, stale: true, asOf: null, priceSessionDate: null, alertsRecorded: 0 };
  }
  const completedDate = latestCompletedSessionDate(state.snapshot, now);
  if (!completedDate || completedDate !== expectedLastCompletedSessionDate(now)) {
    return { plans, evaluatedSymbols: 0, stale: true, asOf: null, priceSessionDate: null, alertsRecorded: 0 };
  }

  const prices: Record<string, number> = {};
  for (const p of open) {
    const close = closeForSession(state.snapshot, p.symbol, completedDate);
    if (close != null) prices[p.symbol] = close;
  }
  const evaluated = Object.keys(prices).length;
  const outcome = open.length ? await evaluateUserPlansWithAlerts(userId, prices, now, db, completedDate) : null;
  const updated = outcome?.plans ?? plans;
  if (outcome && outcome.alertEmailsQueued > 0) {
    try { await deliverPendingPlanAlertEmails(db); }
    catch (error) { console.error("[plan-alerts] email delivery failed:", error); }
  }
  const reviewStale = state.refreshing || state.refreshFailure !== null;
  const reviewed = attachOutcomeReviews(updated, state.snapshot as UniverseSnapshot, completedDate, reviewStale);
  return { plans: reviewed, evaluatedSymbols: evaluated, stale: false, asOf: state.snapshot.completedAt, priceSessionDate: completedDate, alertsRecorded: outcome?.alertsRecorded ?? 0 };
}
