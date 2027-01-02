import { requireAuthDb } from "../auth-db.ts";
import { expectedLastCompletedSessionDate, latestCompletedSessionDate, reviewPlanOutcomes } from "./outcomes.ts";
import { evaluatePlan, isOpenPlanStatus, parseNewPlan, PlanInputError, rowToPlan, type PlanStatus, type UserPlan } from "./plans.ts";
import { getActiveSession, istDateKey } from "../market/marketHours.ts";
import { buildPlanAlertText, isAlertablePlanStatus, planAlertDedupeKey, type PlanStatusChange } from "./planAlerts.ts";
import { deliverPendingPlanAlertEmails, makeManualPlanStatusChange, recordPlanStatusChanges } from "./planAlertServer.ts";
import type { UniverseSnapshot } from "../market/universeSnapshot";

export type PlanDb = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount?: number | null }> };
export type PlanEvaluationSnapshot = Pick<UniverseSnapshot, "providerId" | "benchmark" | "histories">;

export const SELECT = `id, symbol, name, horizon, status, trigger_price, stop_price, target1_price, target2_price, quantity, risk_amount, note, source, status_note, status_price, status_at, last_evaluated_at, last_evaluated_price, plan_payload, created_at, updated_at FROM user_plans`;

export async function listUserPlans(userId: string, db: PlanDb = requireAuthDb()): Promise<UserPlan[]> {
  const result = await db.query(`SELECT ${SELECT} WHERE user_id = $1 ORDER BY CASE WHEN status IN ('watching','triggered','active') THEN 0 ELSE 1 END, updated_at DESC, id DESC LIMIT 200`, [userId]);
  return result.rows.map(rowToPlan);
}

export async function createUserPlan(userId: string, input: unknown, db: PlanDb = requireAuthDb()): Promise<UserPlan> {
  const parsed = parseNewPlan(input);
  const plan = {
    ...parsed,
    analysisSnapshot: parsed.analysisSnapshot
      ? { ...parsed.analysisSnapshot, capturedAt: Date.now() }
      : null,
  };
  const result = await db.query(
    `INSERT INTO user_plans (user_id, symbol, name, horizon, status, trigger_price, stop_price, target1_price, target2_price, quantity, risk_amount, note, source, plan_payload, updated_at)
     VALUES ($1,$2,$3,$4,'watching',$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb, now())
     RETURNING ${SELECT}`,
    [userId, plan.symbol, plan.name, plan.horizon, plan.triggerPrice, plan.stopPrice, plan.target1Price, plan.target2Price, plan.quantity, plan.riskAmount, plan.note, plan.source, JSON.stringify({ analysisSnapshot: plan.analysisSnapshot })],
  );
  const row = result.rows[0];
  if (!row) throw new Error("Could not save plan.");
  return rowToPlan(row);
}

export async function setUserPlanStatus(userId: string, planId: number, status: PlanStatus, note: string, db: PlanDb = requireAuthDb()): Promise<UserPlan | null> {
  const allowed: PlanStatus[] = ["watching","triggered","active","hit_t1","hit_t2","stopped","invalidated","closed","expired"];
  if (!allowed.includes(status)) throw new PlanInputError("Invalid plan status.");
  const before = await db.query("SELECT id, status FROM user_plans WHERE id=$1 AND user_id=$2", [planId, userId]);
  const previous = before.rows[0];
  const result = await db.query(
    `UPDATE user_plans SET status=$3, status_note=$4, status_at=now(), updated_at=now() WHERE id=$1 AND user_id=$2 RETURNING ${SELECT}`,
    [planId, userId, status, note.slice(0, 280)],
  );
  const updated = result.rows[0] ? rowToPlan(result.rows[0]) : null;
  if (updated && previous && isAlertablePlanStatus(status)) {
    const change = makeManualPlanStatusChange(userId, { status: previous.status as PlanStatus }, updated, istDateKey(Date.now()));
    if (change) {
      try {
        await recordPlanStatusChanges([change], db);
        await deliverPendingPlanAlertEmails(db);
      } catch (error) {
        console.error("[plan-alerts] manual status alert failed:", error);
      }
    }
  }
  return updated;
}

export async function deleteUserPlan(userId: string, planId: number, db: PlanDb = requireAuthDb()): Promise<boolean> {
  const result = await db.query("DELETE FROM user_plans WHERE id=$1 AND user_id=$2", [planId, userId]);
  return (result.rowCount ?? 0) > 0;
}

export async function evaluateUserPlansWithAlerts(
  userId: string,
  prices: Record<string, number>,
  now: number,
  db: PlanDb = requireAuthDb(),
  /** Only fresh completed-session evaluations pass a session date and can emit status alerts. */
  sessionDate?: string,
): Promise<{ plans: UserPlan[]; changes: PlanStatusChange[]; alertsRecorded: number; alertEmailsQueued: number }> {
  const plans = await listUserPlans(userId, db);
  const updates: Promise<unknown>[] = [];
  const out: UserPlan[] = [];
  const changes: PlanStatusChange[] = [];
  for (const plan of plans) {
    const price = prices[plan.symbol];
    if (typeof price === "number" && Number.isFinite(price) && price > 0) {
      const ev = evaluatePlan(plan, price, now);
      if (ev) {
        updates.push(db.query(
          `UPDATE user_plans SET status=$3, status_note=$4, status_price=$5, status_at=to_timestamp($6::double precision / 1000.0), last_evaluated_at=to_timestamp($7::double precision / 1000.0), last_evaluated_price=$8, updated_at=now() WHERE id=$1 AND user_id=$2`,
          [plan.id, userId, ev.status, ev.statusNote, ev.statusPrice, ev.statusAt, now, price],
        ));
        const updated = { ...plan, status: ev.status, statusNote: ev.statusNote, statusPrice: ev.statusPrice, statusAt: ev.statusAt, lastEvaluatedAt: now, lastEvaluatedPrice: price, updatedAt: now };
        out.push(updated);
        if (sessionDate && ev.status !== plan.status && isAlertablePlanStatus(ev.status)) {
          const change: PlanStatusChange = {
            userId,
            plan: updated,
            fromStatus: plan.status,
            toStatus: ev.status,
            sessionDate,
            source: "auto",
            dedupeKey: planAlertDedupeKey(sessionDate, plan.id, ev.status, "auto"),
            title: "",
            detail: "",
          };
          const content = buildPlanAlertText(change);
          changes.push({ ...change, title: content.title, detail: content.detail });
        }
        continue;
      }
      updates.push(db.query(
        `UPDATE user_plans SET last_evaluated_at=to_timestamp($3::double precision / 1000.0), last_evaluated_price=$4, updated_at=now() WHERE id=$1 AND user_id=$2 AND status IN ('watching','triggered','active')`,
        [plan.id, userId, now, price],
      ));
      out.push({ ...plan, lastEvaluatedAt: now, lastEvaluatedPrice: price, updatedAt: now });
      continue;
    }
    out.push(plan);
  }
  await Promise.all(updates);
  let alertsRecorded = 0;
  let alertEmailsQueued = 0;
  if (changes.length) {
    try {
      const recorded = await recordPlanStatusChanges(changes, db);
      alertsRecorded = recorded.recorded;
      alertEmailsQueued = recorded.emailQueued;
    } catch (error) {
      console.error("[plan-alerts] status alert recording failed:", error);
    }
  }
  return {
    plans: out.sort((a,b) => (Number(isOpenPlanStatus(b.status)) - Number(isOpenPlanStatus(a.status))) || b.updatedAt - a.updatedAt || b.id - a.id),
    changes,
    alertsRecorded,
    alertEmailsQueued,
  };
}

export async function evaluateUserPlans(userId: string, prices: Record<string, number>, now: number, db: PlanDb = requireAuthDb()): Promise<UserPlan[]> {
  return (await evaluateUserPlansWithAlerts(userId, prices, now, db)).plans;
}

export function closeForSession(snapshot: PlanEvaluationSnapshot, symbol: string, sessionDate: string): number | null {
  const candles = snapshot.histories.get(symbol);
  if (!candles?.length) return null;
  const candle = [...candles].reverse().find((item) => istDateKey(item.t) === sessionDate);
  return candle && Number.isFinite(candle.close) && candle.close > 0 ? candle.close : null;
}

export function attachOutcomeReviews(
  plans: UserPlan[],
  snapshot: UniverseSnapshot,
  completedDate: string | null,
  stale: boolean,
): UserPlan[] {
  return plans.map((plan) => ({
    ...plan,
    outcomeReview: reviewPlanOutcomes(plan, snapshot, completedDate, stale),
  }));
}

export interface PlanMonitoringBatchStatus {
  sessionDateKey: string;
  configuredAccounts: number;
  evaluatedAccounts: number;
  failedAccounts: number;
  alertsRecorded: number;
  alertEmailsSent: number;
  alertFailures: number;
  skippedReason: string | null;
}

export async function evaluateActiveUserPlansFromSnapshot(
  snapshot: PlanEvaluationSnapshot,
  now = Date.now(),
  db: PlanDb = requireAuthDb(),
): Promise<PlanMonitoringBatchStatus> {
  const sessionDateKey = getActiveSession(now).dateKey;
  const expectedDate = expectedLastCompletedSessionDate(now);
  const latestDate = latestCompletedSessionDate(snapshot, now);
  if (snapshot.providerId === "mock" || !expectedDate || latestDate !== expectedDate || expectedDate !== sessionDateKey) {
    return {
      sessionDateKey,
      configuredAccounts: 0,
      evaluatedAccounts: 0,
      failedAccounts: 0,
      alertsRecorded: 0,
      alertEmailsSent: 0,
      alertFailures: 0,
      skippedReason: "A fresh completed NSE session is not available.",
    };
  }

  const accounts = await db.query(
    "SELECT DISTINCT user_id FROM user_plans WHERE status IN ('watching','triggered','active')",
  );
  let evaluatedAccounts = 0;
  let failedAccounts = 0;
  let alertsRecorded = 0;
  let alertFailures = 0;
  let emailQueued = 0;
  for (const account of accounts.rows) {
    const userId = account.user_id;
    if (typeof userId !== "string" || !userId) {
      failedAccounts += 1;
      console.error("[plans] scheduled evaluation returned an invalid account id.");
      continue;
    }
    try {
      const plans = await listUserPlans(userId, db);
      const prices: Record<string, number> = {};
      for (const plan of plans) {
        if (!isOpenPlanStatus(plan.status)) continue;
        const close = closeForSession(snapshot, plan.symbol, expectedDate);
        if (close != null) prices[plan.symbol] = close;
      }
      const outcome = await evaluateUserPlansWithAlerts(userId, prices, now, db, expectedDate);
      alertsRecorded += outcome.alertsRecorded;
      emailQueued += outcome.alertEmailsQueued;
      evaluatedAccounts += 1;
    } catch (error) {
      failedAccounts += 1;
      console.error("[plans] scheduled evaluation failed for an account:", error);
    }
  }
  let alertEmailsSent = 0;
  if (emailQueued > 0) {
    try {
      const delivery = await deliverPendingPlanAlertEmails(db);
      alertEmailsSent = delivery.sent;
      alertFailures += delivery.failed;
    } catch (error) {
      alertFailures += 1;
      console.error("[plan-alerts] scheduled email delivery failed:", error);
    }
  }
  return {
    sessionDateKey,
    configuredAccounts: accounts.rows.length,
    evaluatedAccounts,
    failedAccounts,
    alertsRecorded,
    alertEmailsSent,
    alertFailures,
    skippedReason: null,
  };
}
