import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isTradingDay, getMarketStatus, getActiveSession } from "@/lib/market/marketHours";
import { getWeeklyTop5 } from "@/lib/screen/weeklyTop5Results";
import { emailConfig, sendEmail } from "./smtp";
import { formatRecipientSummary, scheduledAlertRecipients } from "./recipients";
import { brandFooter, brandHeader, BRAND, BRAND_FONT, BRAND_STYLE } from "./brand";
import { acknowledgeTop5Alert, decideTop5Alert, EMPTY_TOP5_STATE, top5AlertMessage, type Top5AlertState } from "./top5AlertRules";
import { deliverAlertBatch } from "./alertDelivery";

/**
 * Emails verified registered users (EMAIL_TO fallback) when the Weekly Top 5's market tier changes, or, after the close, when the
 * list itself changed. Checked every 15 minutes on trading days.
 */
const FILE = join(process.cwd(), ".cache", "top5-alert.json");
const CHECK_MS = 15 * 60_000;
const store = ((globalThis as { __top5Alert?: { timer: ReturnType<typeof setInterval> | null; running: boolean } }).__top5Alert ??= { timer: null, running: false });

function readState(): Top5AlertState {
  try {
    return { ...EMPTY_TOP5_STATE, ...(JSON.parse(readFileSync(FILE, "utf8")) as Partial<Top5AlertState>) };
  } catch {
    return { ...EMPTY_TOP5_STATE };
  }
}

function writeState(state: Top5AlertState) {
  mkdirSync(join(process.cwd(), ".cache"), { recursive: true });
  writeFileSync(FILE, JSON.stringify(state));
}

const esc = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function top5AlertHtml(subject: string, lines: string[]): string {
  const body = lines.map((line) => `<p style="margin:0 0 12px 0;font:14px/1.7 ${BRAND_FONT};color:${BRAND.ink};white-space:pre-line">${esc(line)}</p>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title>${BRAND_STYLE}</head>
<body style="margin:0;padding:0;background:${BRAND.page};-webkit-font-smoothing:antialiased">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BRAND.page}"><tr><td align="center" style="padding:24px 10px">
<table role="presentation" width="620" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:620px;background:#ffffff;border-radius:16px;overflow:hidden;border-collapse:separate">
${brandHeader({ kicker: "Research alert", title: subject.replace(/^Weekly Top 5:\s*/i, ""), subtitle: "Weekly Top 5 · rule-based research" })}
<tr><td style="padding:22px 24px 10px 24px">${body}</td></tr>
${brandFooter(["Automated, rule-based research output — not investment advice. Markets carry risk; please do your own diligence."], "Traders Adda")}
</table></td></tr></table></body></html>`;
}

async function notifyMembers(subject: string, lines: string[]): Promise<boolean> {
  const config = emailConfig();
  if (!config || !lines.length) return false;
  const delivery = await scheduledAlertRecipients();
  if (delivery.recipients.length === 0) {
    console.error("[top5-alert] no email recipients configured.");
    return false;
  }
  const text = lines.join("\n\n");
  const html = top5AlertHtml(subject, lines);
  await sendEmail(subject, html, text, [], delivery.recipients, "other");
  console.log(`[top5-alert] sent to ${formatRecipientSummary(delivery.recipients, delivery.source)}.`);
  return true;
}

async function check(now = Date.now()) {
  if (store.running || !emailConfig() || !isTradingDay(now)) return;
  const shifted = new Date(now + 19_800_000);
  const minutes = shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
  // 09:30 to 16:30 IST: the open, the session and the first look after the close.
  if (minutes < 9 * 60 + 30 || minutes > 16 * 60 + 30) return;
  store.running = true;
  try {
    const live = getMarketStatus(now).isLive;
    const result = getWeeklyTop5(live ? "live" : "completed");
    if (result.status !== "ready") return;
    const { payload } = result;
    const reading = {
      tier: payload.size.key,
      symbols: payload.picks.map((p) => p.symbol),
      afterClose: !live && getActiveSession(now).progress === 1,
      day: shifted.toISOString().slice(0, 10),
    };
    const prev = readState();
    const decision = decideTop5Alert(prev, reading);
    await deliverAlertBatch(prev, decision, async (alert) => {
      const message = top5AlertMessage(alert, payload.picks, payload.breadth50);
      return notifyMembers(message.subject, message.lines);
    }, (state, alert) => acknowledgeTop5Alert(state, alert, reading), writeState);
  } catch (error) {
    console.error("[top5-alert] check failed:", error instanceof Error ? error.message : error);
  } finally {
    store.running = false;
  }
}

export function startTop5Alert() {
  if (store.timer) return;
  void check();
  store.timer = setInterval(() => void check(), CHECK_MS);
  store.timer.unref?.();
}
