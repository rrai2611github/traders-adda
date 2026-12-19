import { sessionFromRequest } from "@/lib/auth-session";
import { requireAuthDb } from "@/lib/auth-db";
import { EQUITIES } from "@/lib/market/universe";
import { getUserSavedScans } from "@/lib/user-saved-scans";
import {
  getUserResearchAlertHistory,
  getUserResearchAlertPreferences,
  markUserResearchAlertHistoryRead,
  saveUserResearchAlertPreferences,
  validateUserResearchAlertPreferences,
} from "@/lib/user-research-alerts";

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const session = await sessionFromRequest(request);
  if (!session) return Response.json({ error: "Sign in is required." }, { status: 401, headers: noStore });

  try {
    const db = requireAuthDb();
    const [preferences, savedScans, history] = await Promise.all([
      getUserResearchAlertPreferences(session.user.id, db),
      getUserSavedScans(session.user.id, db),
      getUserResearchAlertHistory(session.user.id, db),
    ]);
    return Response.json({
      preferences,
      savedScans: savedScans.scans,
      events: history.events,
      lastEvaluatedSessionDate: history.lastEvaluatedSessionDate,
    }, { headers: noStore });
  } catch (error) {
    console.error("[research-alerts] load failed:", error);
    return Response.json({
      error: error instanceof Error ? error.message : "Could not load research alerts.",
    }, { status: 500, headers: noStore });
  }
}

export async function PUT(request: Request) {
  const session = await sessionFromRequest(request);
  if (!session) return Response.json({ error: "Sign in is required." }, { status: 401, headers: noStore });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400, headers: noStore });
  }
  if (!body || typeof body !== "object" || Array.isArray(body) || !("preferences" in body)) {
    return Response.json({ error: "Request must include alert preferences." }, { status: 400, headers: noStore });
  }
  const validated = validateUserResearchAlertPreferences(body.preferences);
  if (!validated.ok) return Response.json({ error: validated.error }, { status: 400, headers: noStore });

  try {
    const db = requireAuthDb();
    const { scans } = await getUserSavedScans(session.user.id, db);
    const availableNames = new Set(scans.map((scan) => scan.name.toLowerCase()));
    const missing = validated.preferences.savedScreenNames.filter((name) => !availableNames.has(name.toLowerCase()));
    if (missing.length) {
      return Response.json({
        error: `These saved screens no longer exist: ${missing.join(", ")}.`,
      }, { status: 400, headers: noStore });
    }
    const supportedSymbols = new Set(EQUITIES.map((equity) => equity.symbol));
    const unsupported = validated.preferences.priceThresholds
      .filter((threshold) => !supportedSymbols.has(threshold.symbol))
      .map((threshold) => threshold.symbol);
    if (unsupported.length) {
      return Response.json({
        error: `Closing-price alerts require symbols in the NSE scan universe: ${[...new Set(unsupported)].join(", ")}.`,
      }, { status: 400, headers: noStore });
    }
    await saveUserResearchAlertPreferences(session.user.id, validated.preferences, db);
    return Response.json({ preferences: validated.preferences }, { headers: noStore });
  } catch (error) {
    console.error("[research-alerts] save failed:", error);
    return Response.json({
      error: error instanceof Error ? error.message : "Could not save research alerts.",
    }, { status: 500, headers: noStore });
  }
}

export async function PATCH(request: Request) {
  const session = await sessionFromRequest(request);
  if (!session) return Response.json({ error: "Sign in is required." }, { status: 401, headers: noStore });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400, headers: noStore });
  }
  if (!body || typeof body !== "object" || Array.isArray(body) || !("markAllRead" in body) || body.markAllRead !== true) {
    return Response.json({ error: "Request must set markAllRead to true." }, { status: 400, headers: noStore });
  }
  try {
    await markUserResearchAlertHistoryRead(session.user.id, requireAuthDb());
    return Response.json({ ok: true }, { headers: noStore });
  } catch (error) {
    console.error("[research-alerts] mark read failed:", error);
    return Response.json({
      error: error instanceof Error ? error.message : "Could not mark research alerts as read.",
    }, { status: 500, headers: noStore });
  }
}
