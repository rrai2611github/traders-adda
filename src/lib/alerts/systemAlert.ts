import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sendTelegram, telegramConfig } from "./telegram";
import { emailConfig, sendEmail } from "./smtp";

const STATE_FILE = join(process.cwd(), ".cache", "system-alerts.json");
const DEFAULT_COOLDOWN_MS = 60 * 60_000; // 1 hour

type Channel = "telegram" | "email";

export interface SystemAlertState {
  lastSentAt: Record<string, number>;
  lastError: string | null;
}

function readState(): SystemAlertState {
  try {
    const parsed = JSON.parse(readFileSync(STATE_FILE, "utf8")) as Partial<SystemAlertState>;
    return {
      lastSentAt: parsed.lastSentAt && typeof parsed.lastSentAt === "object" ? (parsed.lastSentAt as Record<string, number>) : {},
      lastError: typeof parsed.lastError === "string" ? parsed.lastError : null,
    };
  } catch {
    return { lastSentAt: {}, lastError: null };
  }
}

function writeState(state: SystemAlertState) {
  mkdirSync(join(process.cwd(), ".cache"), { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

function canSend(key: string, cooldownMs: number, now: number, state: SystemAlertState): boolean {
  const last = state.lastSentAt[key];
  return typeof last !== "number" || now - last >= cooldownMs;
}

function markSent(key: string, now: number, state: SystemAlertState) {
  state.lastSentAt[key] = now;
  // keep file small
  const entries = Object.entries(state.lastSentAt).sort((a, b) => b[1] - a[1]).slice(0, 200);
  state.lastSentAt = Object.fromEntries(entries);
}

export async function notifySystemAlert(input: {
  key: string;
  title: string;
  message: string;
  cooldownMs?: number;
  channels?: Channel[];
}): Promise<{ sent: Channel[]; skipped: boolean; reason?: string }> {
  const now = Date.now();
  const cooldownMs = input.cooldownMs ?? DEFAULT_COOLDOWN_MS;
  const state = readState();
  if (!canSend(input.key, cooldownMs, now, state)) {
    return { sent: [], skipped: true, reason: "cooldown" };
  }

  const channels = input.channels ?? ["telegram", "email"];
  const sent: Channel[] = [];
  const errors: string[] = [];
  const text = `⚠️ Traders Adda system alert\n${input.title}\n\n${input.message}\n\nTime: ${new Date(now).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST`;
  const html = `<div style="font-family:Arial,sans-serif;line-height:1.5">
    <h3 style="margin:0 0 8px">⚠️ Traders Adda system alert</h3>
    <p style="margin:0 0 8px"><b>${escapeHtml(input.title)}</b></p>
    <p style="margin:0 0 8px;white-space:pre-wrap">${escapeHtml(input.message)}</p>
    <p style="margin:0;color:#666">Time: ${escapeHtml(new Date(now).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }))} IST</p>
  </div>`;

  if (channels.includes("telegram") && telegramConfig()) {
    try {
      await sendTelegram(`<b>⚠️ Traders Adda system alert</b>\n\n<b>${escapeTg(input.title)}</b>\n${escapeTg(input.message)}\n\n<i>${escapeTg(new Date(now).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }))} IST</i>`);
      sent.push("telegram");
    } catch (e) {
      errors.push(`telegram: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  if (channels.includes("email") && emailConfig()) {
    try {
      await sendEmail(`[Traders Adda] System alert: ${input.title}`, html, text, [], undefined, "other");
      sent.push("email");
    } catch (e) {
      errors.push(`email: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  if (sent.length > 0) {
    markSent(input.key, now, state);
    state.lastError = errors.length ? errors.join(" | ") : null;
    writeState(state);
    return { sent, skipped: false, reason: errors.length ? errors.join(" | ") : undefined };
  }

  state.lastError = errors.length ? errors.join(" | ") : "No alert channel configured";
  writeState(state);
  return { sent: [], skipped: false, reason: state.lastError ?? undefined };
}

function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function escapeTg(s: string) {
  return escapeHtml(s);
}
