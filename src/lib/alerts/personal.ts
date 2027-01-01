import { emailConfig, sendEmail } from "./smtp";
import { brandFooter, brandHeader, BRAND, BRAND_FONT, BRAND_STYLE } from "./brand.ts";

/**
 * Alerts meant for the owner only (paper-trading fills/stops, broker login reminder, positions/plan/health).
 * They go by email to PERSONAL_ALERT_EMAIL, never to the registered-member list, and are skipped
 * when that address or the email API settings are missing.
 */

const esc = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function ownerAlertAddress(): string | null {
  const address = process.env.PERSONAL_ALERT_EMAIL?.trim();
  return address && address.includes("@") && emailConfig() ? address : null;
}

function ownerHtml(subject: string, lines: string[]): string {
  const body = lines.map((line) => `<p style="margin:0 0 12px 0;font:14px/1.7 ${BRAND_FONT};color:${BRAND.ink};white-space:pre-line">${esc(line)}</p>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title>${BRAND_STYLE}</head>
<body style="margin:0;padding:0;background:${BRAND.page};-webkit-font-smoothing:antialiased">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BRAND.page}"><tr><td align="center" style="padding:24px 10px">
<table role="presentation" width="620" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:620px;background:#ffffff;border-radius:16px;overflow:hidden;border-collapse:separate">
${brandHeader({ kicker: "Owner alert", title: subject, subtitle: "Personal alert · not sent to members" })}
<tr><td style="padding:22px 24px 10px 24px">${body}</td></tr>
${brandFooter(["This email was sent only to the configured owner address."], "Traders Adda")}
</table></td></tr></table></body></html>`;
}

/** Sends one email to the owner. Returns false when alerts are not configured or sending fails; never throws. */
export async function notifyOwner(subject: string, lines: string[]): Promise<boolean> {
  const to = ownerAlertAddress();
  if (!to || !lines.length) return false;
  try {
    await sendEmail(subject, ownerHtml(subject, lines), lines.join("\n\n"), [], to, "owner");
    return true;
  } catch (error) {
    console.error("[alerts] owner email failed:", error instanceof Error ? error.message : error);
    return false;
  }
}
