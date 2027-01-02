import { createHash } from "node:crypto";
import { requireAuthDb } from "../auth-db.ts";
import { emailProviderConfig, sendEmailViaProvider } from "../emailProvider.ts";
import { logoAttachment } from "../alerts/brandAssets.ts";
import { recordEmailActivity } from "../alerts/emailActivity.ts";
import {
  buildPlanAlertEmail,
  buildPlanAlertText,
  DEFAULT_PLAN_ALERT_PREFERENCES,
  isAlertablePlanStatus,
  planAlertDedupeKey,
  type PlanAlertPreferences,
  type PlanStatusChange,
  type UserPlanAlert,
} from "./planAlerts.ts";
export type { UserPlanAlert } from "./planAlerts.ts";
import { PlanInputError, rowToPlan, type PlanStatus } from "./plans.ts";

export type PlanAlertDb = {
  query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount?: number | null }>;
};

export interface PlanAlertRecordingStatus {
  recorded: number;
  emailQueued: number;
}

export interface PlanAlertDeliveryStatus {
  attempted: number;
  sent: number;
  failed: number;
}

const MAX_DELIVERY_ATTEMPTS = 3;
const DELIVERY_BATCH_SIZE = 20;
const SELECT_PLAN = `id, symbol, name, horizon, status, trigger_price, stop_price, target1_price, target2_price, quantity, risk_amount, note, source, status_note, status_price, status_at, last_evaluated_at, last_evaluated_price, plan_payload, created_at, updated_at FROM user_plans`;

function asBool(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  if (value === "true" || value === 1) return true;
  if (value === "false" || value === 0) return false;
  return fallback;
}

function asIso(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString();
  return typeof value === "string" ? value : null;
}

function parsePreferences(row: Record<string, unknown> | undefined): PlanAlertPreferences {
  if (!row) return { ...DEFAULT_PLAN_ALERT_PREFERENCES };
  return { inApp: asBool(row.in_app, true), email: asBool(row.email, false) };
}

export async function getPlanAlertPreferences(userId: string, db: PlanAlertDb = requireAuthDb()): Promise<PlanAlertPreferences> {
  const result = await db.query("SELECT in_app, email FROM user_plan_alert_preferences WHERE user_id = $1", [userId]);
  return parsePreferences(result.rows[0]);
}

export async function setPlanAlertPreferences(
  userId: string,
  input: unknown,
  db: PlanAlertDb = requireAuthDb(),
): Promise<PlanAlertPreferences> {
  if (input == null || typeof input !== "object" || Array.isArray(input)) {
    throw new PlanInputError("Send alert preferences as a JSON object.");
  }
  const values = input as Record<string, unknown>;
  for (const key of ["inApp", "email"] as const) {
    if (key in values && typeof values[key] !== "boolean") {
      throw new PlanInputError(`Plan alert preference ${key} must be true or false.`);
    }
  }
  const current = await getPlanAlertPreferences(userId, db);
  const next: PlanAlertPreferences = {
    inApp: typeof values.inApp === "boolean" ? values.inApp : current.inApp,
    email: typeof values.email === "boolean" ? values.email : current.email,
  };
  await db.query(
    `INSERT INTO user_plan_alert_preferences (user_id, in_app, email, updated_at)
     VALUES ($1, $2, $3, now())
     ON CONFLICT (user_id) DO UPDATE SET in_app = EXCLUDED.in_app, email = EXCLUDED.email, updated_at = now()`,
    [userId, next.inApp, next.email],
  );
  return next;
}

/** Deduped in-app + optional email queue insert. Never sends mail synchronously. */
export async function recordPlanStatusChanges(
  changes: ReadonlyArray<PlanStatusChange>,
  db: PlanAlertDb = requireAuthDb(),
): Promise<PlanAlertRecordingStatus> {
  let recorded = 0;
  let emailQueued = 0;
  const preferenceCache = new Map<string, PlanAlertPreferences>();
  for (const change of changes) {
    if (!isAlertablePlanStatus(change.toStatus) || change.fromStatus === change.toStatus) continue;
    let preferences = preferenceCache.get(change.userId);
    if (!preferences) {
      preferences = await getPlanAlertPreferences(change.userId, db);
      preferenceCache.set(change.userId, preferences);
    }
    const content = buildPlanAlertText(change);
    const emailStatus = preferences.email ? "pending" : "not_requested";
    const result = await db.query(
      `INSERT INTO user_plan_alert_deliveries
        (user_id, plan_id, symbol, session_date, dedupe_key, from_status, to_status, status_price, status_note, title, detail, in_app, email_status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       ON CONFLICT (user_id, dedupe_key) DO NOTHING
       RETURNING id`,
      [
        change.userId,
        change.plan.id,
        change.plan.symbol,
        change.sessionDate,
        change.dedupeKey,
        change.fromStatus,
        change.toStatus,
        change.plan.statusPrice,
        String(change.plan.statusNote ?? "").slice(0, 280),
        content.title,
        content.detail.slice(0, 600),
        preferences.inApp,
        emailStatus,
      ],
    );
    if (result.rowCount && result.rowCount > 0) {
      recorded += 1;
      if (emailStatus === "pending") emailQueued += 1;
    }
  }
  return { recorded, emailQueued };
}

export function makeManualPlanStatusChange(
  userId: string,
  before: { status: PlanStatus },
  after: PlanStatusChange["plan"] & { status: PlanStatus },
  sessionDate: string,
): PlanStatusChange | null {
  // Price-driven statuses belong to automatic evaluation; manual changes alert for invalidation/close/reopen.
  if (!isAlertablePlanStatus(after.status) || before.status === after.status) return null;
  if (["triggered", "hit_t1", "hit_t2", "stopped"].includes(after.status)) return null;
  const change: PlanStatusChange = {
    userId,
    plan: after,
    fromStatus: before.status,
    toStatus: after.status,
    sessionDate,
    source: "manual",
    dedupeKey: planAlertDedupeKey(sessionDate, after.id, after.status, "manual"),
    title: "",
    detail: "",
  };
  const content = buildPlanAlertText(change);
  return { ...change, title: content.title, detail: content.detail };
}

function alertFromRow(row: Record<string, unknown>): UserPlanAlert {
  return {
    id: Number(row.id),
    planId: Number(row.plan_id),
    symbol: String(row.symbol),
    sessionDate: asIso(row.session_date)?.slice(0, 10) ?? "",
    fromStatus: String(row.from_status) as PlanStatus,
    toStatus: String(row.to_status) as PlanStatus,
    title: String(row.title ?? ""),
    detail: String(row.detail ?? ""),
    inApp: asBool(row.in_app, true),
    emailStatus: String(row.email_status ?? "not_requested"),
    readAt: asIso(row.read_at),
    createdAt: asIso(row.created_at) ?? new Date(0).toISOString(),
  };
}

export async function listUserPlanAlerts(userId: string, db: PlanAlertDb = requireAuthDb(), limit = 50): Promise<UserPlanAlert[]> {
  const result = await db.query(
    `SELECT id, plan_id, symbol, session_date, from_status, to_status, title, detail, in_app, email_status, read_at, created_at
     FROM user_plan_alert_deliveries
     WHERE user_id = $1 AND in_app = true
     ORDER BY created_at DESC, id DESC
     LIMIT $2`,
    [userId, Math.min(Math.max(Math.trunc(limit), 1), 100)],
  );
  return result.rows.map(alertFromRow);
}

export async function markUserPlanAlertsRead(userId: string, db: PlanAlertDb = requireAuthDb()): Promise<number> {
  const result = await db.query(
    "UPDATE user_plan_alert_deliveries SET read_at = now(), updated_at = now() WHERE user_id = $1 AND in_app = true AND read_at IS NULL",
    [userId],
  );
  return result.rowCount ?? 0;
}

/** Claim and send due per-user alert emails. Safe to call repeatedly; dedup + attempts prevent resends. */
export async function deliverPendingPlanAlertEmails(
  db: PlanAlertDb = requireAuthDb(),
): Promise<PlanAlertDeliveryStatus> {
  const provider = emailProviderConfig();
  if (!provider) return { attempted: 0, sent: 0, failed: 0 };

  const claimed = await db.query(
    `WITH candidates AS (
       SELECT d.id, d.user_id, d.dedupe_key, d.title, d.detail, d.plan_id, d.session_date, d.symbol,
              d.from_status, d.to_status, d.status_price, d.status_note, u.email
       FROM user_plan_alert_deliveries d
       JOIN "user" u ON u.id = d.user_id
       JOIN user_plans pl ON pl.id = d.plan_id AND pl.user_id = d.user_id
       LEFT JOIN user_plan_alert_preferences p ON p.user_id = d.user_id
       WHERE (d.email_status IN ('pending','failed')
              OR (d.email_status = 'sending' AND d.updated_at < now() - interval '5 minutes'))
         AND d.email_attempts < $1
         AND u."emailVerified" = true
         AND COALESCE(u.banned, false) = false
         AND u.email IS NOT NULL AND trim(u.email) <> ''
         AND COALESCE(p.email, false) = true
       ORDER BY d.created_at ASC, d.id ASC
       LIMIT $2
       FOR UPDATE OF d SKIP LOCKED
     ), claimed AS (
       UPDATE user_plan_alert_deliveries AS d
       SET email_status = 'sending', email_attempts = d.email_attempts + 1, updated_at = now(), last_error = NULL
       FROM candidates
       WHERE d.id = candidates.id
       RETURNING d.id
     )
     SELECT candidates.*, claimed.id AS claimed_id
     FROM candidates JOIN claimed USING (id)`,
    [MAX_DELIVERY_ATTEMPTS, DELIVERY_BATCH_SIZE],
  );

  let sent = 0;
  let failed = 0;
  for (const row of claimed.rows) {
    const deliveryId = Number(row.id);
    try {
      const planRow = await db.query(`SELECT ${SELECT_PLAN} WHERE id = $1 AND user_id = $2`, [row.plan_id, row.user_id]);
      const plan = planRow.rows[0] ? rowToPlan(planRow.rows[0]) : null;
      if (!plan) throw new Error("The saved plan is no longer available.");
      const change = {
        plan: {
          ...plan,
          status: String(row.to_status) as PlanStatus,
          statusNote: String(row.status_note ?? ""),
          statusPrice: row.status_price == null ? null : Number(row.status_price),
        },
        fromStatus: String(row.from_status) as PlanStatus,
        toStatus: String(row.to_status) as PlanStatus,
        title: String(row.title),
        detail: String(row.detail),
        sessionDate: asIso(row.session_date)?.slice(0, 10) ?? "",
      };
      const email = buildPlanAlertEmail(change);
      const idempotencyKey = createHash("sha256").update(`plan-alert:${String(row.dedupe_key)}`).digest("hex");
      const messageId = await sendEmailViaProvider({
        from: provider.from,
        to: String(row.email),
        subject: email.subject,
        html: email.html,
        text: email.text,
        attachments: [logoAttachment()],
        idempotencyKey,
      });
      await db.query(
        `UPDATE user_plan_alert_deliveries
         SET email_status = 'sent', provider_message_id = $3, email_sent_at = now(), updated_at = now(), last_error = NULL
         WHERE id = $1`,
        [deliveryId, row.user_id, messageId],
      );
      recordEmailActivity({
        source: "other",
        subject: email.subject,
        test: false,
        status: "accepted",
        detail: `Resend accepted the request as ${messageId} for the saved-plan status alert.`,
      });
      sent += 1;
    } catch (error) {
      const detail = (error instanceof Error ? error.message : String(error)).slice(0, 500);
      await db.query(
        `UPDATE user_plan_alert_deliveries
         SET email_status = 'failed', last_error = $2, updated_at = now()
         WHERE id = $1`,
        [deliveryId, detail],
      );
      console.error("[plan-alerts] email delivery failed:", { deliveryId, error: detail });
      failed += 1;
    }
  }
  return { attempted: claimed.rows.length, sent, failed };
}

/** Retries pending per-user alert emails even when no new market scan runs. */
export function startPlanAlertEmailWorker() {
  const globalRef = globalThis as typeof globalThis & {
    __planAlertEmailTimer?: ReturnType<typeof setInterval>;
    __planAlertEmailRunning?: boolean;
  };
  if (globalRef.__planAlertEmailTimer) return;
  const tick = async () => {
    if (globalRef.__planAlertEmailRunning) return;
    globalRef.__planAlertEmailRunning = true;
    try {
      const result = await deliverPendingPlanAlertEmails();
      if (result.attempted > 0) {
        console.info(`[plan-alerts] email delivery: ${result.sent} sent, ${result.failed} failed.`);
      }
    } catch (error) {
      console.error("[plan-alerts] email worker failed:", error);
    } finally {
      globalRef.__planAlertEmailRunning = false;
    }
  };
  void tick();
  globalRef.__planAlertEmailTimer = setInterval(() => void tick(), 120_000);
  globalRef.__planAlertEmailTimer.unref?.();
}
