import { sessionFromRequest } from "@/lib/auth-session";
import { requireAuthDb } from "@/lib/auth-db";
import { getUniverseSnapshot } from "@/lib/market/universeSnapshot";
import { createUserPlan, deleteUserPlan, evaluateUserPlansFromMarket, listUserPlans, setUserPlanStatus } from "@/lib/plans/server";
import { getPlanAlertPreferences, listUserPlanAlerts, markUserPlanAlertsRead, setPlanAlertPreferences } from "@/lib/plans/planAlertServer";
import { expectedLastCompletedSessionDate, latestCompletedSessionDate, reviewPlanOutcomes } from "@/lib/plans/outcomes";
import { PlanInputError, type PlanStatus } from "@/lib/plans/plans";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store" };

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  return !origin || !host || new URL(origin).host === host;
}

export async function GET(request: Request) {
  const session = await sessionFromRequest(request);
  if (!session) return Response.json({ error: "Sign in is required." }, { status: 401, headers: noStore });
  try {
    const db = requireAuthDb();
    const [plans, preferences, alerts] = await Promise.all([
      listUserPlans(session.user.id, db),
      getPlanAlertPreferences(session.user.id, db).catch(() => null),
      listUserPlanAlerts(session.user.id, db).catch(() => []),
    ]);
    const base = { plans, preferences, alerts };
    try {
      const state = getUniverseSnapshot();
      if (state.status !== "ready") return Response.json(base, { headers: noStore });
      const now = Date.now();
      const completedDate = latestCompletedSessionDate(state.snapshot, now);
      const stale = state.snapshot.providerId === "mock"
        || state.refreshing
        || state.refreshFailure !== null
        || completedDate !== expectedLastCompletedSessionDate(now);
      const reviewed = plans.map((plan) => ({
        ...plan,
        outcomeReview: reviewPlanOutcomes(plan, state.snapshot, completedDate, stale),
      }));
      return Response.json({ ...base, plans: reviewed }, { headers: noStore });
    } catch (error) {
      console.error("[plans] outcome review failed:", error);
      return Response.json({
        ...base,
        outcomeReviewError: error instanceof Error ? error.message : "Could not load plan outcome reviews.",
      }, { headers: noStore });
    }
  } catch (error) {
    console.error("[plans] load failed:", error);
    return Response.json({ error: error instanceof Error ? error.message : "Could not load plans." }, { status: 500, headers: noStore });
  }
}

export async function POST(request: Request) {
  const session = await sessionFromRequest(request);
  if (!session) return Response.json({ error: "Sign in is required." }, { status: 401, headers: noStore });
  if (!sameOrigin(request)) return Response.json({ error: "Cross-origin requests are not allowed." }, { status: 403, headers: noStore });

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("bad");
    body = parsed as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Send a JSON object." }, { status: 400, headers: noStore });
  }

  try {
    const db = requireAuthDb();
    if (body.action === "create") {
      const plan = await createUserPlan(session.user.id, body.plan ?? body, db);
      return Response.json({ plan }, { headers: noStore });
    }
    if (body.action === "status") {
      const id = Number(body.id);
      if (!Number.isSafeInteger(id) || id < 1) return Response.json({ error: "Plan id is required." }, { status: 400, headers: noStore });
      const plan = await setUserPlanStatus(session.user.id, id, String(body.status ?? "") as PlanStatus, typeof body.note === "string" ? body.note : "", db);
      if (!plan) return Response.json({ error: "Plan not found." }, { status: 404, headers: noStore });
      return Response.json({ plan }, { headers: noStore });
    }
    if (body.action === "delete") {
      const id = Number(body.id);
      if (!Number.isSafeInteger(id) || id < 1) return Response.json({ error: "Plan id is required." }, { status: 400, headers: noStore });
      const deleted = await deleteUserPlan(session.user.id, id, db);
      if (!deleted) return Response.json({ error: "Plan not found." }, { status: 404, headers: noStore });
      return Response.json({ ok: true }, { headers: noStore });
    }
    if (body.action === "evaluate") {
      const result = await evaluateUserPlansFromMarket(session.user.id, Date.now(), db);
      return Response.json(result, { headers: noStore });
    }
    if (body.action === "preferences") {
      const preferences = await setPlanAlertPreferences(session.user.id, body.preferences, db);
      return Response.json({ preferences }, { headers: noStore });
    }
    if (body.action === "markAlertsRead") {
      const marked = await markUserPlanAlertsRead(session.user.id, db);
      return Response.json({ marked }, { headers: noStore });
    }
    return Response.json({ error: "Unknown action." }, { status: 400, headers: noStore });
  } catch (error) {
    console.error("[plans] update failed:", error);
    const status = error instanceof PlanInputError ? 400 : 500;
    return Response.json({ error: error instanceof Error ? error.message : "Could not save plan." }, { status, headers: noStore });
  }
}
