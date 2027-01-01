import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getResultsDates, daysUntil } from "@/lib/market/boardMeetings";
import { getMarketStatus, getActiveSession, isTradingDay, istDateKey } from "@/lib/market/marketHours";
import { getUniverseSnapshot } from "@/lib/market/universeSnapshot";
import { movingAverageBreadth } from "@/lib/screen/breadth";
import { readyToRun } from "@/lib/screen/readyToRun";
import { scanUniverse } from "@/lib/screen/scan";
import { emailConfig, sendEmail } from "./smtp";
import { formatRecipientSummary, scheduledAlertRecipients } from "./recipients";
import { brandFooter, brandHeader, BRAND, BRAND_FONT, BRAND_STYLE } from "./brand";
import { acknowledgeReadyAlert, decideReadyAlert, EMPTY_READY_STATE, readyAlertMessage, type ReadyAlertState } from "./readyAlertRules";
import { deliverAlertBatch } from "./alertDelivery";

/**
 * Emails verified registered users (EMAIL_TO fallback) when a "Ready to run" stock breaks out, and after the close when new stocks join the list.
 * Checked every 15 minutes on trading days.
 */
const FILE = join(process.cwd(), ".cache", "ready-alert.json");
const CHECK_MS = 15 * 60_000;
const store = ((globalThis as { __readyAlert?: { timer: ReturnType<typeof setInterval> | null; running: boolean } }).__readyAlert ??= { timer: null, running: false });

function readState(): ReadyAlertState {
  try {
    return { ...EMPTY_READY_STATE, ...(JSON.parse(readFileSync(FILE, "utf8")) as Partial<ReadyAlertState>) };
  } catch {
    return { ...EMPTY_READY_STATE };
  }
}

function writeState(state: ReadyAlertState) {
  mkdirSync(join(process.cwd(), ".cache"), { recursive: true });
  writeFileSync(FILE, JSON.stringify(state));
}

const esc = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function readyAlertHtml(subject: string, lines: string[]): string {
  const body = lines.map((line) => `<p style="margin:0 0 12px 0;font:14px/1.7 ${BRAND_FONT};color:${BRAND.ink};white-space:pre-line">${esc(line)}</p>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title>${BRAND_STYLE}</head>
<body style="margin:0;padding:0;background:${BRAND.page};-webkit-font-smoothing:antialiased">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BRAND.page}"><tr><td align="center" style="padding:24px 10px">
<table role="presentation" width="620" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:620px;background:#ffffff;border-radius:16px;overflow:hidden;border-collapse:separate">
${brandHeader({ kicker: "Research alert", title: subject.replace(/^Ready to run:\s*/i, ""), subtitle: "Ready to run · rule-based research" })}
<tr><td style="padding:22px 24px 10px 24px">${body}</td></tr>
${brandFooter(["Automated, rule-based research output — not investment advice. Markets carry risk; please do your own diligence."], "Traders Adda")}
</table></td></tr></table></body></html>`;
}

async function notifyMembers(subject: string, lines: string[]): Promise<boolean> {
  const config = emailConfig();
  if (!config || !lines.length) return false;
  const delivery = await scheduledAlertRecipients();
  if (delivery.recipients.length === 0) {
    console.error("[ready-alert] no email recipients configured.");
    return false;
  }
  const text = lines.join("\n\n");
  const html = readyAlertHtml(subject, lines);
  await sendEmail(subject, html, text, [], delivery.recipients, "other");
  console.log(`[ready-alert] sent to ${formatRecipientSummary(delivery.recipients, delivery.source)}.`);
  return true;
}

async function check(now = Date.now()) {
  if (store.running || !emailConfig() || !isTradingDay(now)) return;
  const shifted = new Date(now + 19_800_000);
  const minutes = shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
  if (minutes < 9 * 60 + 30 || minutes > 16 * 60 + 30) return;
  store.running = true;
  try {
    const snapshot = getUniverseSnapshot();
    if (snapshot.status !== "ready") return;
    const scan = scanUniverse(snapshot.snapshot);
    const eligible = scan.metrics.filter((row) => row.passesFloor);
    const ready = readyToRun(eligible).map((r) => ({ symbol: r.row.symbol, rs: r.row.rs ?? 0, underPivot: r.underPivot }));
    const broke = eligible
      .filter((row) => row.stage === "breakout" && row.rs != null && row.rs >= 85 && row.ext != null && row.ext > 0 && row.ext <= 5 && row.vs50 != null && row.vs50 > 0)
      .map((row) => ({ symbol: row.symbol, rs: row.rs ?? 0, ext: row.ext ?? 0 }));
    const live = getMarketStatus(now).isLive;
    const reading = { day: shifted.toISOString().slice(0, 10), afterClose: !live && getActiveSession(now).progress === 1, ready, broke };
    const previous = readState();
    const decision = decideReadyAlert(previous, reading);
    if (decision.alerts.length) {
      const today = istDateKey(now);
      const calendar = await getResultsDates(today);
      const resultsInDays = Object.fromEntries(Object.entries(calendar?.dates ?? {}).map(([symbol, date]) => [symbol, daysUntil(date, today)]));
      const breadth50 = movingAverageBreadth(eligible, "vs50").percent;
      await deliverAlertBatch(previous, decision, async (alert) => {
        const message = readyAlertMessage(alert, { breadth50, resultsInDays });
        return notifyMembers(message.subject, message.lines);
      }, (state, alert) => acknowledgeReadyAlert(state, alert, reading), writeState);
    } else {
      writeState(decision.state);
    }
  } catch (error) {
    console.error("[ready-alert] check failed:", error instanceof Error ? error.message : error);
  } finally {
    store.running = false;
  }
}

export function startReadyAlert() {
  if (store.timer) return;
  void check();
  store.timer = setInterval(() => void check(), CHECK_MS);
  store.timer.unref?.();
}
