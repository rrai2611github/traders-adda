import { sessionFromRequest } from "@/lib/auth-session";
import { requireAuthDb } from "@/lib/auth-db";
import { PlanInputError } from "@/lib/plans/plans";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  getUserNotificationCounts,
  listUserNotifications,
  markAllUserNotificationsRead,
  markUserNotificationRead,
  setNotificationPreferences,
} from "@/lib/user-notifications";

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
    const url = new URL(request.url);
    if (url.searchParams.get("count") === "1") {
      const counts = await getUserNotificationCounts(session.user.id, db);
      return Response.json({ unreadCount: counts.total, counts }, { headers: noStore });
    }
    const requestedCategory = url.searchParams.get("category");
    const category = requestedCategory === "research" || requestedCategory === "plan" ? requestedCategory : "all";
    const unreadOnly = url.searchParams.get("unread") === "1";
    const result = await listUserNotifications(session.user.id, { category, unreadOnly }, db);
    return Response.json(result, { headers: noStore });
  } catch (error) {
    console.error("[notifications] load failed:", error);
    // Before the account migration runs, keep the bell quiet instead of breaking the page.
    if (new URL(request.url).searchParams.get("count") === "1") {
      return Response.json({ unreadCount: 0, counts: { research: 0, plan: 0, total: 0 } }, { headers: noStore });
    }
    return Response.json({
      items: [],
      counts: { research: 0, plan: 0, total: 0 },
      preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES },
      error: error instanceof Error ? error.message : "Could not load alerts.",
    }, { status: 500, headers: noStore });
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
    if (body.action === "markAllRead") {
      await markAllUserNotificationsRead(session.user.id, db);
      return Response.json({ ok: true }, { headers: noStore });
    }
    if (body.action === "markRead") {
      const id = typeof body.id === "string" ? body.id : "";
      if (!/^(research|plan):\d{1,18}$/.test(id)) {
        return Response.json({ error: "Invalid notification id." }, { status: 400, headers: noStore });
      }
      const marked = await markUserNotificationRead(session.user.id, id, db);
      return Response.json({ ok: marked }, { headers: noStore });
    }
    if (body.action === "preferences") {
      const preferences = await setNotificationPreferences(session.user.id, body.preferences, db);
      return Response.json({ preferences }, { headers: noStore });
    }
    return Response.json({ error: "Unknown notification action." }, { status: 400, headers: noStore });
  } catch (error) {
    if (error instanceof PlanInputError) {
      return Response.json({ error: error.message }, { status: 400, headers: noStore });
    }
    console.error("[notifications] update failed:", error);
    return Response.json({ error: error instanceof Error ? error.message : "Could not update alerts." }, { status: 500, headers: noStore });
  }
}
