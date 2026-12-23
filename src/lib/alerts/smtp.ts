import { emailProviderConfig, sendEmailViaProvider, verifyEmailProvider, type EmailAttachment } from "../emailProvider.ts";
import { emailFailureDetail, recordEmailActivity, type EmailActivitySource } from "./emailActivity.ts";

export type { EmailAttachment } from "../emailProvider.ts";

export interface EmailConfig {
  from: string;
  fromName: string;
  to: string;
}

/** EMAIL_TO may list several comma-separated addresses; a repeated one would otherwise get duplicate mail. */
function uniqueRecipients(value: string | undefined): string {
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const address of (value ?? "").split(",")) {
    const trimmed = address.trim();
    const key = trimmed.toLowerCase();
    if (!trimmed || seen.has(key)) continue;
    seen.add(key);
    kept.push(trimmed);
  }
  return kept.join(",");
}

export function defaultAlertRecipients(): string {
  return uniqueRecipients(process.env.EMAIL_TO);
}

export function emailConfig(): EmailConfig | null {
  const provider = emailProviderConfig();
  if (!provider) return null;
  return { from: provider.from, fromName: provider.fromName, to: defaultAlertRecipients() };
}

export async function verifyEmailConnection(): Promise<void> {
  const config = emailConfig();
  if (!config) throw new Error("Email is not configured: set RESEND_API_KEY and EMAIL_FROM.");
  await verifyEmailProvider();
}

/** Resend's per-message recipient list is capped; send large member lists in small sequential batches. */
const RECIPIENT_BATCH_SIZE = 25;

export async function sendEmail(
  subject: string,
  html: string,
  text: string,
  attachments: EmailAttachment[] = [],
  /** Overrides default recipients for a one-off/test send. */
  to?: string | string[],
  source: EmailActivitySource = "other",
): Promise<string> {
  const activity = { source, subject, test: subject.startsWith("[TEST]") };
  const recipients = uniqueRecipients((Array.isArray(to) ? to.join(",") : (to?.trim() || defaultAlertRecipients()))).split(",").filter(Boolean);
  try {
    const config = emailConfig();
    if (!config) throw new Error("Email is not configured: set RESEND_API_KEY and EMAIL_FROM.");
    if (!recipients.length) throw new Error("No email recipients configured. Add verified registered users or set EMAIL_TO.");

    let firstMessageId = "";
    for (let i = 0; i < recipients.length; i += RECIPIENT_BATCH_SIZE) {
      const batch = recipients.slice(i, i + RECIPIENT_BATCH_SIZE);
      const messageId = await sendEmailViaProvider({
        from: config.from,
        to: batch,
        subject,
        html,
        text,
        attachments,
      });
      firstMessageId ||= messageId;
      recordEmailActivity({
        ...activity, status: "accepted",
        detail: `Resend accepted the request as ${messageId} for ${batch.length} recipient${batch.length === 1 ? "" : "s"}. Inbox delivery is not confirmed.`,
      });
      console.log(`[email] Resend accepted "${subject}" from ${config.from} to ${batch.length} recipient${batch.length === 1 ? "" : "s"}: ${messageId}`);
      if (i + RECIPIENT_BATCH_SIZE < recipients.length) {
        await new Promise((resolve) => setTimeout(resolve, 350));
      }
    }
    return firstMessageId;
  } catch (error) {
    recordEmailActivity({ ...activity, status: "failed", detail: emailFailureDetail(error) });
    throw error;
  }
}
