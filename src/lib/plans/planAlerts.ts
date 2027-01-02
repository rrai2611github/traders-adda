import { formatPrice } from "../format.ts";
import { BRAND, BRAND_FONT, BRAND_STYLE, brandFooter, brandHeader, brandSection } from "../alerts/brand.ts";
import { WEBSITE } from "../alerts/telegramFormat.ts";
import { PLAN_STATUS_LABEL, type PlanStatus } from "./plans.ts";

export interface PlanAlertPreferences {
  inApp: boolean;
  email: boolean;
}

export const DEFAULT_PLAN_ALERT_PREFERENCES: PlanAlertPreferences = {
  inApp: true,
  email: false,
};

/** Statuses that matter to a saved plan; routine last-price checks never create an alert. */
export const PLAN_ALERT_STATUSES = new Set<PlanStatus>([
  "triggered",
  "hit_t1",
  "hit_t2",
  "stopped",
  "invalidated",
  "closed",
]);

export interface PlanAlertPlanInfo {
  id: number;
  symbol: string;
  name: string;
  triggerPrice: number | null;
  stopPrice: number | null;
  target1Price: number | null;
  target2Price: number | null;
  statusNote: string;
  statusPrice: number | null;
}

export interface UserPlanAlert {
  id: number;
  planId: number;
  symbol: string;
  sessionDate: string;
  fromStatus: PlanStatus;
  toStatus: PlanStatus;
  title: string;
  detail: string;
  inApp: boolean;
  emailStatus: string;
  readAt: string | null;
  createdAt: string;
}

export interface PlanStatusChange {
  userId: string;
  plan: PlanAlertPlanInfo;
  fromStatus: PlanStatus;
  toStatus: PlanStatus;
  sessionDate: string;
  source: "auto" | "manual";
  dedupeKey: string;
  title: string;
  detail: string;
}

export const escHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function planAlertDedupeKey(sessionDate: string, planId: number, toStatus: PlanStatus, source: "auto" | "manual" = "auto"): string {
  return `${sessionDate}:${source}:plan:${planId}:${toStatus}`;
}

export function isAlertablePlanStatus(status: PlanStatus): boolean {
  return PLAN_ALERT_STATUSES.has(status);
}

export function buildPlanAlertText(change: Pick<PlanStatusChange, "plan" | "fromStatus" | "toStatus" | "sessionDate">): { title: string; detail: string } {
  const { plan, fromStatus, toStatus, sessionDate } = change;
  const label = PLAN_STATUS_LABEL[toStatus];
  const title = `${plan.symbol} · ${label}`;
  const note = plan.statusNote?.trim();
  const price = plan.statusPrice != null ? `Observed close ₹${formatPrice(plan.statusPrice)}` : "";
  const parts = [
    `Your saved plan for ${plan.name || plan.symbol} moved from ${PLAN_STATUS_LABEL[fromStatus]} to ${label}.`,
    note || "",
    price,
    `Session: ${sessionDate}.`,
  ].filter(Boolean);
  return { title, detail: parts.join(" ") };
}

export function buildPlanAlertEmail(change: Pick<PlanStatusChange, "plan" | "toStatus" | "title" | "detail" | "sessionDate">): {
  subject: string;
  html: string;
  text: string;
} {
  const subject = `[My Plans] ${change.title}`;
  const summary = escHtml(change.detail);
  const levels = [
    ["Trigger", change.plan.triggerPrice],
    ["Stop", change.plan.stopPrice],
    ["Target 1", change.plan.target1Price],
    ["Target 2", change.plan.target2Price],
  ] as const;
  const levelCells = levels
    .map(([label, value]) => `<td width="25%" style="padding:0 4px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BRAND.panel};border:1px solid ${BRAND.panelLine};border-radius:10px">
        <tr><td style="padding:9px 10px">
          <div style="font:700 9px ${BRAND_FONT};letter-spacing:0.8px;text-transform:uppercase;color:#7d8aa3">${escHtml(label)}</div>
          <div style="font:800 14px ${BRAND_FONT};color:#ffffff;padding-top:3px">${value == null ? "—" : `₹${formatPrice(value)}`}</div>
        </td></tr>
      </table>
    </td>`)
    .join("");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escHtml(subject)}</title>${BRAND_STYLE}</head>
<body style="margin:0;padding:0;background:${BRAND.page};-webkit-font-smoothing:antialiased">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BRAND.page}"><tr><td align="center" style="padding:24px 10px">
<table role="presentation" width="620" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:620px;background:#ffffff;border-radius:16px;overflow:hidden;border-collapse:separate">
${brandHeader({ kicker: "My Plans status alert", title: change.title, subtitle: `Session ${change.sessionDate} · personal saved plan update` })}
<tr><td style="padding:20px 24px 6px 24px">
  ${brandSection("●", "What changed")}
  <p style="margin:0;font:14px/1.7 ${BRAND_FONT};color:${BRAND.ink}">${summary}</p>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:18px"><tr>${levelCells}</tr></table>
  <p style="margin:18px 0 0 0;font:12px/1.6 ${BRAND_FONT};color:${BRAND.muted}">Status is based on completed-session closes, not actual fills or live quotes. Review your plan before acting: <a href="${WEBSITE}plans" style="color:#047857;font-weight:700">Open My Plans</a>.</p>
</td></tr>
${brandFooter([
  "Personal plan tracking for educational purposes only. Levels are indicative, not buy/sell recommendations. Not investment advice.",
  "No orders are placed. Verify live prices and manage your risk.",
], "Traders Adda")}
</table></td></tr></table></body></html>`;
  const text = [
    subject,
    "",
    change.detail,
    "",
    "Trigger: " + (change.plan.triggerPrice == null ? "—" : `₹${formatPrice(change.plan.triggerPrice)}`),
    "Stop: " + (change.plan.stopPrice == null ? "—" : `₹${formatPrice(change.plan.stopPrice)}`),
    "Target 1: " + (change.plan.target1Price == null ? "—" : `₹${formatPrice(change.plan.target1Price)}`),
    "Target 2: " + (change.plan.target2Price == null ? "—" : `₹${formatPrice(change.plan.target2Price)}`),
    "",
    "Status is based on completed-session closes, not actual fills or live quotes.",
    `Open My Plans: ${WEBSITE}plans`,
    "",
    "Technical research for educational purposes only. Levels are indicative, not buy/sell recommendations. Not investment advice. Verify live prices and manage your risk.",
  ].join("\n");
  return { subject, html, text };
}
