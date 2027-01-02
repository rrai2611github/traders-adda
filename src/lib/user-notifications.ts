import { requireAuthDb } from "./auth-db.ts";
import { PlanInputError } from "./plans/plans.ts";
import { getPlanAlertPreferences, setPlanAlertPreferences } from "./plans/planAlertServer.ts";

export type NotificationCategory = "research" | "plan";

export interface NotificationPreferences {
  /** Show research alert events (watchlist, Top 10, saved screen, price thresholds) in the unified inbox. */
  researchInApp: boolean;
  /** Show My Plans status alerts in the unified inbox. */
  planInApp: boolean;
  /** Send My Plans status alerts by email to the verified account address. */
  planEmail: boolean;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  researchInApp: true,
  planInApp: true,
  planEmail: false,
};

export interface UserNotification {
  /** Namespaced stable id: `research:<id>` or `plan:<id>`. */
  id: string;
  category: NotificationCategory;
  /** Research event kind, or the plan status reached (`hit_t1`, `stopped`, ...). */
  kind: string;
  planId: number | null;
  title: string;
  detail: string;
  symbols: string[];
  sessionDate: string;
  readAt: string | null;
  createdAt: string;
  /** Deep link into the matching view. */
  href: string;
}

export interface NotificationCounts {
  research: number;
  plan: number;
  total: number;
}

export type NotificationDb = {
  query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount?: number | null }>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function parseSymbols(value: unknown): string[] {
  const raw = typeof value === "string" ? JSON.parse(value) as unknown : value;
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

function asIso(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString();
  return typeof value === "string" ? value : null;
}

function asDateKey(value: unknown): string {
  return asIso(value)?.slice(0, 10) ?? "";
}

export function notificationHref(item: Pick<UserNotification, "category" | "kind" | "symbols">): string {
  if (item.category === "plan") return "/plans";
  if (item.symbols.length === 1) return `/?stock=${encodeURIComponent(item.symbols[0])}`;
  if (item.kind.startsWith("watchlist_")) return "/#watchlist";
  if (item.kind.startsWith("saved_screen_")) return "/#stock-screener";
  if (item.kind.startsWith("top10_")) return "/#picks";
  return "/#research";
}

export async function getNotificationPreferences(
  userId: string,
  db: NotificationDb = requireAuthDb(),
): Promise<NotificationPreferences> {
  const [researchResult, planPreferences] = await Promise.all([
    db.query("SELECT research_in_app FROM user_notification_preferences WHERE user_id = $1", [userId]),
    getPlanAlertPreferences(userId, db),
  ]);
  const stored = researchResult.rows[0]?.research_in_app;
  return {
    researchInApp: typeof stored === "boolean" ? stored : stored === 1 || stored === "true",
    planInApp: planPreferences.inApp,
    planEmail: planPreferences.email,
  };
}

export async function setNotificationPreferences(
  userId: string,
  input: unknown,
  db: NotificationDb = requireAuthDb(),
): Promise<NotificationPreferences> {
  if (!isRecord(input)) throw new PlanInputError("Send notification preferences as a JSON object.");
  for (const key of ["researchInApp", "planInApp", "planEmail"] as const) {
    if (key in input && typeof input[key] !== "boolean") {
      throw new PlanInputError(`Notification preference ${key} must be true or false.`);
    }
  }
  const current = await getNotificationPreferences(userId, db);
  const next: NotificationPreferences = {
    researchInApp: typeof input.researchInApp === "boolean" ? input.researchInApp : current.researchInApp,
    planInApp: typeof input.planInApp === "boolean" ? input.planInApp : current.planInApp,
    planEmail: typeof input.planEmail === "boolean" ? input.planEmail : current.planEmail,
  };
  if (next.researchInApp !== current.researchInApp) {
    await db.query(
      `INSERT INTO user_notification_preferences (user_id, research_in_app, updated_at)
       VALUES ($1, $2, now())
       ON CONFLICT (user_id) DO UPDATE SET research_in_app = EXCLUDED.research_in_app, updated_at = now()`,
      [userId, next.researchInApp],
    );
  }
  if (next.planInApp !== current.planInApp || next.planEmail !== current.planEmail) {
    await setPlanAlertPreferences(userId, { inApp: next.planInApp, email: next.planEmail }, db);
  }
  return next;
}

/** Unread counts for the streams enabled in the user's preferences. */
export async function getUserNotificationCounts(
  userId: string,
  db: NotificationDb = requireAuthDb(),
  preferences?: NotificationPreferences,
): Promise<NotificationCounts> {
  const prefs = preferences ?? await getNotificationPreferences(userId, db);
  const result = await db.query(
    `SELECT
       (SELECT count(*)::int FROM user_research_alert_events WHERE user_id = $1 AND read_at IS NULL) AS research_unread,
       (SELECT count(*)::int FROM user_plan_alert_deliveries WHERE user_id = $1 AND in_app = true AND read_at IS NULL) AS plan_unread`,
    [userId],
  );
  const row = result.rows[0];
  const research = prefs.researchInApp ? Number(row?.research_unread ?? 0) : 0;
  const plan = prefs.planInApp ? Number(row?.plan_unread ?? 0) : 0;
  return { research, plan, total: research + plan };
}

const RESEARCH_BRANCH = `
  SELECT ('research:' || e.id::text) AS id,
         'research'::text AS category,
         e.kind::text AS kind,
         NULL::bigint AS plan_id,
         e.payload->>'title' AS title,
         e.payload->>'detail' AS detail,
         COALESCE(e.payload->'symbols', '[]'::jsonb) AS symbols,
         e.session_date::text AS session_date,
         e.read_at,
         e.created_at,
         e.id AS sort_id
  FROM user_research_alert_events e
  WHERE e.user_id = $1`;

const PLAN_BRANCH = `
  SELECT ('plan:' || d.id::text) AS id,
         'plan'::text AS category,
         d.to_status::text AS kind,
         d.plan_id,
         d.title,
         d.detail,
         jsonb_build_array(d.symbol) AS symbols,
         d.session_date::text AS session_date,
         d.read_at,
         d.created_at,
         d.id AS sort_id
  FROM user_plan_alert_deliveries d
  WHERE d.user_id = $1 AND d.in_app = true`;

/** Chronologically merged, deduped (by namespaced id) per-user alert inbox. */
export async function listUserNotifications(
  userId: string,
  options: {
    preferences?: NotificationPreferences;
    category?: NotificationCategory | "all";
    unreadOnly?: boolean;
    limit?: number;
  } = {},
  db: NotificationDb = requireAuthDb(),
): Promise<{ items: UserNotification[]; counts: NotificationCounts; preferences: NotificationPreferences }> {
  const preferences = options.preferences ?? await getNotificationPreferences(userId, db);
  const branches: string[] = [];
  if (preferences.researchInApp && options.category !== "plan") branches.push(RESEARCH_BRANCH);
  if (preferences.planInApp && options.category !== "research") branches.push(PLAN_BRANCH);
  const [counts, items] = await Promise.all([
    getUserNotificationCounts(userId, db, preferences),
    branches.length
      ? db.query(
          `SELECT * FROM (${branches.join(" UNION ALL ")}) n
           ${options.unreadOnly ? "WHERE n.read_at IS NULL" : ""}
           ORDER BY n.created_at DESC, n.sort_id DESC, n.id DESC
           LIMIT $2`,
          [userId, Math.min(Math.max(Math.trunc(options.limit ?? 100), 1), 100)],
        )
      : Promise.resolve({ rows: [] }),
  ]);

  const mapped: UserNotification[] = items.rows.map((row) => {
    const item: Omit<UserNotification, "href"> = {
      id: String(row.id),
      category: row.category === "plan" ? "plan" : "research",
      kind: String(row.kind ?? ""),
      planId: row.plan_id == null ? null : Number(row.plan_id),
      title: String(row.title ?? ""),
      detail: String(row.detail ?? ""),
      symbols: parseSymbols(row.symbols),
      sessionDate: asDateKey(row.session_date),
      readAt: asIso(row.read_at),
      createdAt: asIso(row.created_at) ?? new Date(0).toISOString(),
    };
    return { ...item, href: notificationHref(item) };
  });
  return { items: mapped, counts, preferences };
}

export async function markAllUserNotificationsRead(userId: string, db: NotificationDb = requireAuthDb()): Promise<void> {
  await Promise.all([
    db.query("UPDATE user_research_alert_events SET read_at = now() WHERE user_id = $1 AND read_at IS NULL", [userId]),
    db.query("UPDATE user_plan_alert_deliveries SET read_at = now(), updated_at = now() WHERE user_id = $1 AND in_app = true AND read_at IS NULL", [userId]),
  ]);
}

export async function markUserNotificationRead(
  userId: string,
  id: string,
  db: NotificationDb = requireAuthDb(),
): Promise<boolean> {
  const match = /^(research|plan):(\d{1,18})$/.exec(id);
  if (!match) return false;
  const table = match[1] === "research" ? "user_research_alert_events" : "user_plan_alert_deliveries";
  const result = await db.query(
    `UPDATE ${table} SET read_at = now()${match[1] === "plan" ? ", updated_at = now()" : ""} WHERE user_id = $1 AND id = $2 AND read_at IS NULL`,
    [userId, Number(match[2])],
  );
  return (result.rowCount ?? 0) > 0;
}
