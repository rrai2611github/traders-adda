import { requireAuthDb } from "@/lib/auth-db";
import { getFreshUniverseSnapshot, type UniverseSnapshot } from "@/lib/market/universeSnapshot";
import { expectedLastCompletedSessionDate, latestCompletedSessionDate, reviewPlanOutcomes } from "./outcomes";
import { evaluatePlan, isOpenPlanStatus, parseNewPlan, PlanInputError, rowToPlan, type PlanStatus, type UserPlan } from "./plans";
import { getActiveSession, istDateKey } from "@/lib/market/marketHours";

type PlanDb = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount?: number | null }> };

const SELECT = `id, symbol, name, horizon, status, trigger_price, stop_price, target1_price, target2_price, quantity, risk_amount, note, source, status_note, status_price, status_at, last_evaluated_at, last_evaluated_price, plan_payload, created_at, updated_at FROM user_plans`;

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
  const result = await db.query(
    `UPDATE user_plans SET status=$3, status_note=$4, status_at=now(), updated_at=now() WHERE id=$1 AND user_id=$2 RETURNING ${SELECT}`,
    [planId, userId, status, note.slice(0, 280)],
  );
  return result.rows[0] ? rowToPlan(result.rows[0]) : null;
}

export async function deleteUserPlan(userId: string, planId: number, db: PlanDb = requireAuthDb()): Promise<boolean> {
  const result = await db.query("DELETE FROM user_plans WHERE id=$1 AND user_id=$2", [planId, userId]);
  return (result.rowCount ?? 0) > 0;
}

export async function evaluateUserPlans(userId: string, prices: Record<string, number>, now: number, db: PlanDb = requireAuthDb()): Promise<UserPlan[]> {
  const plans = await listUserPlans(userId, db);
  const updates: Promise<unknown>[] = [];
  const out: UserPlan[] = [];
  for (const plan of plans) {
    const price = prices[plan.symbol];
    if (typeof price === "number" && Number.isFinite(price) && price > 0) {
      const ev = evaluatePlan(plan, price, now);
      if (ev) {
        updates.push(db.query(
          `UPDATE user_plans SET status=$3, status_note=$4, status_price=$5, status_at=to_timestamp($6::double precision / 1000.0), last_evaluated_at=to_timestamp($7::double precision / 1000.0), last_evaluated_price=$8, updated_at=now() WHERE id=$1 AND user_id=$2`,
          [plan.id, userId, ev.status, ev.statusNote, ev.statusPrice, ev.statusAt, now, price],
        ));
        out.push({ ...plan, status: ev.status, statusNote: ev.statusNote, statusPrice: ev.statusPrice, statusAt: ev.statusAt, lastEvaluatedAt: now, lastEvaluatedPrice: price, updatedAt: now });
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
  // return sorted with updated in-memory statuses
  return out.sort((a,b) => (Number(isOpenPlanStatus(b.status)) - Number(isOpenPlanStatus(a.status))) || b.updatedAt - a.updatedAt || b.id - a.id);
}


export async function evaluateUserPlansFromMarket(userId: string, now = Date.now(), db: PlanDb = requireAuthDb()): Promise<{ plans: UserPlan[]; evaluatedSymbols: number; stale: boolean; asOf: number | null; priceSessionDate: string | null }> {
  const plans = await listUserPlans(userId, db);
  const open = plans.filter((p) => isOpenPlanStatus(p.status));

  const state = await getFreshUniverseSnapshot();
  if (state.status !== "ready" || state.snapshot.providerId === "mock") {
    return { plans, evaluatedSymbols: 0, stale: true, asOf: null, priceSessionDate: null };
  }
  const completedDate = latestCompletedSessionDate(state.snapshot, now);
  if (!completedDate || completedDate !== expectedLastCompletedSessionDate(now)) {
    return { plans, evaluatedSymbols: 0, stale: true, asOf: null, priceSessionDate: null };
  }

  const prices: Record<string, number> = {};
  for (const p of open) {
    const close = closeForSession(state.snapshot, p.symbol, completedDate);
    if (close != null) prices[p.symbol] = close;
  }
  const evaluated = Object.keys(prices).length;
  const updated = open.length ? await evaluateUserPlans(userId, prices, now, db) : plans;
  const reviewStale = state.refreshing || state.refreshFailure !== null;
  const reviewed = attachOutcomeReviews(updated, state.snapshot, completedDate, reviewStale);
  return { plans: reviewed, evaluatedSymbols: evaluated, stale: false, asOf: state.snapshot.completedAt, priceSessionDate: completedDate };
}

function closeForSession(snapshot: UniverseSnapshot, symbol: string, sessionDate: string): number | null {
  const candles = snapshot.histories.get(symbol);
  if (!candles?.length) return null;
  const candle = [...candles].reverse().find((item) => istDateKey(item.t) === sessionDate);
  return candle && Number.isFinite(candle.close) && candle.close > 0 ? candle.close : null;
}

function attachOutcomeReviews(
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
  skippedReason: string | null;
}

export async function evaluateActiveUserPlansFromSnapshot(
  snapshot: UniverseSnapshot,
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
      skippedReason: "A fresh completed NSE session is not available.",
    };
  }

  const accounts = await db.query(
    "SELECT DISTINCT user_id FROM user_plans WHERE status IN ('watching','triggered','active')",
  );
  let evaluatedAccounts = 0;
  let failedAccounts = 0;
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
      await evaluateUserPlans(userId, prices, now, db);
      evaluatedAccounts += 1;
    } catch (error) {
      failedAccounts += 1;
      console.error("[plans] scheduled evaluation failed for an account:", error);
    }
  }
  return {
    sessionDateKey,
    configuredAccounts: accounts.rows.length,
    evaluatedAccounts,
    failedAccounts,
    skippedReason: null,
  };
}
