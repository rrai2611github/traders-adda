import { createHash } from "node:crypto";
import { emailProviderConfig, sendEmailViaProvider } from "./emailProvider";
import { requireAuthDb } from "./auth-db";
import { deploymentUpdateEmail } from "./deploymentUpdateFormat";

const WORKER_INTERVAL_MS = 15_000;
const DELIVERY_BATCH_SIZE = 10;
const MAX_DELIVERIES_PER_RUN = 50;
const MAX_DELIVERY_ATTEMPTS = 3;
const DELIVERY_DELAY_MS = 350;
const LEASE_MINUTES = 5;
const DELIVERY_LEASE_MINUTES = 4;

interface Announcement {
  deployment_id: string;
  commit_message: string;
}

interface Delivery {
  user_id: string;
  email: string;
  attempts: number;
}

let workerTimer: NodeJS.Timeout | null = null;
let workerRunning = false;

export async function enqueueDeploymentUpdate(input: {
  deploymentId: string;
  projectId: string;
  environmentId: string;
  serviceId: string;
  commitSha: string;
  commitMessage: string;
}): Promise<boolean> {
  const client = await requireAuthDb().connect();
  try {
    await client.query("BEGIN");
    const inserted = await client.query(
      `INSERT INTO product_update_announcements
        (deployment_id, project_id, environment_id, service_id, commit_sha, commit_message)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (deployment_id) DO NOTHING
       RETURNING deployment_id`,
      [input.deploymentId, input.projectId, input.environmentId, input.serviceId, input.commitSha, input.commitMessage],
    );
    if (!inserted.rowCount) {
      await client.query("COMMIT");
      return false;
    }

    await client.query(
      `INSERT INTO product_update_email_deliveries (deployment_id, user_id)
       SELECT $1, id
       FROM "user"
       WHERE "emailVerified" = true AND COALESCE(banned, false) = false
       ON CONFLICT (deployment_id, user_id) DO NOTHING`,
      [input.deploymentId],
    );
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export function startDeploymentUpdateWorker(): void {
  if (workerTimer || process.env.RAILWAY_ENVIRONMENT_NAME?.trim().toLowerCase() !== "production") return;
  if (!process.env.RAILWAY_DEPLOYMENT_ID) return;

  const run = () => {
    if (workerRunning) return;
    workerRunning = true;
    void processNextAnnouncement()
      .catch((error) => console.error("[product-updates] worker failed:", error instanceof Error ? error.message : error))
      .finally(() => { workerRunning = false; });
  };
  workerTimer = setInterval(run, WORKER_INTERVAL_MS);
  workerTimer.unref();
  run();
}

async function processNextAnnouncement(): Promise<void> {
  if (!emailProviderConfig()) {
    console.error("[product-updates] sender is not configured; queued announcements remain pending.");
    return;
  }
  const baseUrl = process.env.BETTER_AUTH_URL?.trim();
  if (!baseUrl) {
    console.error("[product-updates] BETTER_AUTH_URL is not configured; queued announcements remain pending.");
    return;
  }
  const appUrl = new URL("/", baseUrl).toString();

  const pool = requireAuthDb();
  const lockClient = await pool.connect();
  let locked = false;
  try {
    const lock = await lockClient.query<{ locked: boolean }>(
      "SELECT pg_try_advisory_lock(hashtext($1)) AS locked",
      ["traders-adda-product-update-worker"],
    );
    locked = lock.rows[0]?.locked === true;
    if (!locked) return;

    const claimed = await pool.query<Announcement>(
      `WITH candidate AS (
         SELECT deployment_id
         FROM product_update_announcements
         WHERE status = 'pending'
            OR (status = 'sending' AND lease_until < now())
         ORDER BY created_at
         LIMIT 1
         FOR UPDATE SKIP LOCKED
       )
       UPDATE product_update_announcements AS announcement
       SET status = 'sending',
           attempts = announcement.attempts + 1,
           lease_until = now() + ($1 * interval '1 minute'),
           updated_at = now()
       FROM candidate
       WHERE announcement.deployment_id = candidate.deployment_id
       RETURNING announcement.deployment_id, announcement.commit_message`,
      [LEASE_MINUTES],
    );
    const announcement = claimed.rows[0];
    if (!announcement) return;

    let processed = 0;
    while (processed < MAX_DELIVERIES_PER_RUN) {
      await expireStaleDeliveries(pool, announcement.deployment_id);
      await skipIneligibleRecipients(pool, announcement.deployment_id);
      const batch = await claimDeliveryBatch(pool, announcement.deployment_id);
      if (!batch.length) break;

      for (const delivery of batch) {
        await sendDelivery(pool, announcement, delivery, appUrl);
        processed += 1;
        if (processed % DELIVERY_BATCH_SIZE === 0) {
          await pool.query(
            `UPDATE product_update_announcements
             SET lease_until = now() + ($2 * interval '1 minute'), updated_at = now()
             WHERE deployment_id = $1 AND status = 'sending'`,
            [announcement.deployment_id, LEASE_MINUTES],
          );
        }
        if (processed < MAX_DELIVERIES_PER_RUN) {
          await new Promise((resolve) => setTimeout(resolve, DELIVERY_DELAY_MS));
        }
        if (processed >= MAX_DELIVERIES_PER_RUN) break;
      }
    }

    await finishAnnouncement(pool, announcement.deployment_id);
  } finally {
    if (locked) {
      await lockClient.query(
        "SELECT pg_advisory_unlock(hashtext($1))",
        ["traders-adda-product-update-worker"],
      );
    }
    lockClient.release();
  }
}

async function expireStaleDeliveries(pool: ReturnType<typeof requireAuthDb>, deploymentId: string): Promise<void> {
  await pool.query(
    `UPDATE product_update_email_deliveries
     SET status = 'failed', last_error = 'Delivery lease expired before completion.', updated_at = now()
     WHERE deployment_id = $1
       AND status = 'sending'
       AND updated_at < now() - ($2 * interval '1 minute')`,
    [deploymentId, DELIVERY_LEASE_MINUTES],
  );
}

async function skipIneligibleRecipients(pool: ReturnType<typeof requireAuthDb>, deploymentId: string): Promise<void> {
  await pool.query(
    `UPDATE product_update_email_deliveries AS delivery
     SET status = 'skipped', updated_at = now()
     WHERE delivery.deployment_id = $1
       AND (
         delivery.status IN ('pending', 'failed')
         OR (delivery.status = 'sending' AND delivery.updated_at < now() - ($2 * interval '1 minute'))
       )
       AND NOT EXISTS (
         SELECT 1 FROM "user"
         WHERE "user".id = delivery.user_id
           AND "user"."emailVerified" = true
           AND COALESCE("user".banned, false) = false
       )`,
    [deploymentId, DELIVERY_LEASE_MINUTES],
  );
}

async function claimDeliveryBatch(
  pool: ReturnType<typeof requireAuthDb>,
  deploymentId: string,
): Promise<Delivery[]> {
  const result = await pool.query<Delivery>(
    `WITH candidates AS (
       SELECT delivery.deployment_id, delivery.user_id, "user".email
       FROM product_update_email_deliveries AS delivery
       JOIN "user" ON "user".id = delivery.user_id
       WHERE delivery.deployment_id = $1
         AND "user"."emailVerified" = true
         AND COALESCE("user".banned, false) = false
         AND (
           delivery.status IN ('pending', 'failed')
           AND delivery.attempts < $3
         )
       ORDER BY delivery.user_id
       LIMIT $2
       FOR UPDATE OF delivery SKIP LOCKED
     ),
     claimed AS (
       UPDATE product_update_email_deliveries AS delivery
       SET status = 'sending', attempts = delivery.attempts + 1, updated_at = now(), last_error = NULL
       FROM candidates
       WHERE delivery.deployment_id = candidates.deployment_id
         AND delivery.user_id = candidates.user_id
       RETURNING delivery.user_id, delivery.attempts
     )
     SELECT candidates.user_id, candidates.email, claimed.attempts
     FROM candidates
     JOIN claimed USING (user_id)`,
    [deploymentId, DELIVERY_BATCH_SIZE, MAX_DELIVERY_ATTEMPTS],
  );
  return result.rows;
}

async function sendDelivery(
  pool: ReturnType<typeof requireAuthDb>,
  announcement: Announcement,
  delivery: Delivery,
  appUrl: string,
): Promise<void> {
  const email = deploymentUpdateEmail(announcement.commit_message, appUrl);
  const idempotencyKey = createHash("sha256")
    .update(`product-update:${announcement.deployment_id}:${delivery.user_id}`)
    .digest("hex");
  try {
    const messageId = await sendEmailViaProvider({
      to: delivery.email,
      ...email,
      idempotencyKey,
    });
    await pool.query(
      `UPDATE product_update_email_deliveries
       SET status = 'sent', provider_message_id = $3, updated_at = now(), last_error = NULL
       WHERE deployment_id = $1 AND user_id = $2`,
      [announcement.deployment_id, delivery.user_id, messageId],
    );
  } catch (error) {
    const detail = (error instanceof Error ? error.message : String(error)).slice(0, 500);
    await pool.query(
      `UPDATE product_update_email_deliveries
       SET status = 'failed', last_error = $3, updated_at = now()
       WHERE deployment_id = $1 AND user_id = $2`,
      [announcement.deployment_id, delivery.user_id, detail],
    );
    console.error("[product-updates] recipient delivery failed:", {
      deploymentId: announcement.deployment_id,
      error: detail,
    });
  }
}

async function finishAnnouncement(pool: ReturnType<typeof requireAuthDb>, deploymentId: string): Promise<void> {
  await pool.query(
    `UPDATE product_update_announcements AS announcement
     SET status = CASE
           WHEN EXISTS (
             SELECT 1 FROM product_update_email_deliveries
             WHERE deployment_id = announcement.deployment_id
               AND (status IN ('pending', 'sending') OR (status = 'failed' AND attempts < $2))
           ) THEN 'pending'
           WHEN EXISTS (
             SELECT 1 FROM product_update_email_deliveries
             WHERE deployment_id = announcement.deployment_id AND status = 'failed'
           ) THEN 'failed'
           ELSE 'sent'
         END,
         lease_until = NULL,
         updated_at = now()
     WHERE announcement.deployment_id = $1`,
    [deploymentId, MAX_DELIVERY_ATTEMPTS],
  );
}
