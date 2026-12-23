import { requireAuthDb } from "../auth-db.ts";
import { defaultAlertRecipients } from "./smtp.ts";

function unique(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const email = value.trim().toLowerCase();
    if (!email || seen.has(email)) continue;
    seen.add(email);
    out.push(email);
  }
  return out;
}

export async function scheduledAlertRecipients(): Promise<{ recipients: string[]; source: "registered-users" | "email-to" | "none" }> {
  // Prefer verified, non-banned registered users. Fall back to EMAIL_TO so alerts still work before user emails are ready.
  try {
    const result = await requireAuthDb().query<{ email: string }>(
      `SELECT email FROM "user"
       WHERE "emailVerified" = true
         AND COALESCE(banned, false) = false
         AND email IS NOT NULL
         AND trim(email) <> ''
       ORDER BY "createdAt" ASC`,
    );
    const recipients = unique(result.rows.map((row) => row.email));
    if (recipients.length > 0) return { recipients, source: "registered-users" };
  } catch (error) {
    // If account DB is temporarily unavailable, fall back to EMAIL_TO instead of dropping scheduled alerts.
    console.error("[alerts] could not load registered alert recipients:", error instanceof Error ? error.message : error);
  }

  const fallback = unique(defaultAlertRecipients().split(","));
  if (fallback.length > 0) return { recipients: fallback, source: "email-to" };
  return { recipients: [], source: "none" };
}

export function formatRecipientSummary(recipients: string[], source: "registered-users" | "email-to" | "none"): string {
  if (source === "registered-users") return `${recipients.length} verified registered user${recipients.length === 1 ? "" : "s"}`;
  if (source === "email-to") return `EMAIL_TO (${recipients.length} address${recipients.length === 1 ? "" : "es"})`;
  return "no recipients";
}
