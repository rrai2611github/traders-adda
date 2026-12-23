import { requireAdminResponse } from "@/lib/auth-session";
import { requireAuthDb } from "@/lib/auth-db";
import { sendHourlyTestEmail } from "@/lib/alerts/hourlyEmail";
import { sendPreOpenTestEmail } from "@/lib/alerts/preOpenEmail";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store" };

type Body = { kind?: "hourly" | "preopen"; userIds?: string[]; allVerified?: boolean };

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  return !origin || !host || new URL(origin).host === host;
}
function isEmail(value: string): boolean { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value); }

export async function POST(request: Request) {
  const denied = await requireAdminResponse(request);
  if (denied) return denied;
  if (!sameOrigin(request)) return Response.json({ error: "Cross-origin requests are not allowed." }, { status: 403, headers: noStore });

  let body: Body;
  try { body = await request.json() as Body; } catch { return Response.json({ error: "Invalid JSON body." }, { status: 400, headers: noStore }); }
  const kind = body.kind === "preopen" ? "preopen" : body.kind === "hourly" ? "hourly" : null;
  if (!kind) return Response.json({ error: "kind must be 'hourly' or 'preopen'." }, { status: 400, headers: noStore });

  const userIds = Array.isArray(body.userIds) ? [...new Set(body.userIds.filter((id): id is string => typeof id === "string" && id.length > 0))] : [];
  const allVerified = body.allVerified === true;
  if (!allVerified && userIds.length === 0) return Response.json({ error: "Select at least one registered user, or choose all verified users." }, { status: 400, headers: noStore });
  if (userIds.length > 100) return Response.json({ error: "Select up to 100 users at a time." }, { status: 400, headers: noStore });

  try {
    const db = requireAuthDb();
    const rows = allVerified
      ? (await db.query<{ id: string; email: string; name: string }>(
          `SELECT id, email, COALESCE(name, '') AS name FROM "user"
           WHERE "emailVerified" = true AND COALESCE(banned, false) = false AND email IS NOT NULL AND trim(email) <> ''
           ORDER BY "createdAt" DESC LIMIT 200`,
        )).rows
      : (await db.query<{ id: string; email: string; name: string }>(
          `SELECT id, email, COALESCE(name, '') AS name FROM "user" WHERE id = ANY($1::text[]) AND email IS NOT NULL AND trim(email) <> ''`,
          [userIds],
        )).rows;

    const recipients = rows.map((row) => ({ ...row, email: row.email.trim().toLowerCase() })).filter((row) => isEmail(row.email));
    if (recipients.length === 0) return Response.json({ error: "No valid registered email recipients found." }, { status: 400, headers: noStore });

    const sent: Array<{ userId: string; email: string; messageId: string }> = [];
    const failed: Array<{ userId: string; email: string; error: string }> = [];
    for (const recipient of recipients) {
      try {
        const result = kind === "preopen"
          ? await sendPreOpenTestEmail(recipient.email, { allowAnyRecipient: true })
          : await sendHourlyTestEmail(recipient.email, { allowAnyRecipient: true });
        sent.push({ userId: recipient.id, email: recipient.email, messageId: result.messageId });
      } catch (error) {
        failed.push({ userId: recipient.id, email: recipient.email, error: error instanceof Error ? error.message : String(error) });
      }
    }
    return Response.json({ ok: failed.length === 0, kind, requested: recipients.length, sent, failed }, { status: failed.length === 0 ? 200 : 207, headers: noStore });
  } catch (error) {
    console.error("[admin-alert-email-test] failed:", error);
    return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500, headers: noStore });
  }
}
