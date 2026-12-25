import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getActiveSession } from "@/lib/market/marketHours";
import { getSwingStagesResults } from "@/lib/screen/swingStagesResults";
import { buildSwingStageMessage, evaluateSwingStageChanges, type SwingTracked } from "./swingStageAlert";
import { sendTelegram, telegramConfig } from "./telegram";
import { reportAlertSendFailure } from "./systemAlertHelpers";

const STATE_FILE = join(process.cwd(), ".cache", "telegram-swing-stages.json");
const DEDUPE_MAX = 2000;

interface State {
  lastCheckedAt: number | null;
  lastSentAt: number | null;
  lastError: string | null;
  tracked: Record<string, SwingTracked>;
  sentKeys: string[];
}
const empty = (): State => ({ lastCheckedAt: null, lastSentAt: null, lastError: null, tracked: {}, sentKeys: [] });

function readState(): State {
  try {
    const p = JSON.parse(readFileSync(STATE_FILE, "utf8")) as Partial<State>;
    return {
      lastCheckedAt: typeof p.lastCheckedAt === "number" ? p.lastCheckedAt : null,
      lastSentAt: typeof p.lastSentAt === "number" ? p.lastSentAt : null,
      lastError: typeof p.lastError === "string" ? p.lastError : null,
      tracked: p.tracked && typeof p.tracked === "object" ? (p.tracked as Record<string, SwingTracked>) : {},
      sentKeys: Array.isArray(p.sentKeys) ? p.sentKeys.filter((v): v is string => typeof v === "string").slice(-DEDUPE_MAX) : [],
    };
  } catch { return empty(); }
}
function writeState(s: State) { mkdirSync(join(process.cwd(), ".cache"), { recursive: true }); writeFileSync(STATE_FILE, JSON.stringify(s, null, 2)); }

function keyOf(e: { symbol: string; reason: string }, sessionDateKey: string) { return `${sessionDateKey}|${e.symbol}|${e.reason}`; }

export function swingStageStatus() {
  const s = readState();
  return { lastCheckedAt: s.lastCheckedAt, lastSentAt: s.lastSentAt, lastError: s.lastError, trackedCount: Object.keys(s.tracked).length, sentKeyCount: s.sentKeys.length };
}

export function previewSwingStageChanges(): { ok: true; text: string; events: number } | { ok: false; reason: string } {
  const res = getSwingStagesResults();
  if (res.status !== "ready") return { ok: false, reason: "The NSE universe is still loading or unavailable." };
  const state = readState();
  const { events } = evaluateSwingStageChanges(res.payload, state.tracked);
  const seen = new Set(state.sentKeys);
  const fresh = events.filter((e) => !seen.has(keyOf(e, res.payload.sessionDateKey)));
  return { ok: true, text: fresh.length ? buildSwingStageMessage(fresh, res.payload) : "No swing stage changes since the last checkpoint.", events: fresh.length };
}

export async function sendSwingStageChangesNow(): Promise<{ parts: number; events: number; message?: string }> {
  const res = getSwingStagesResults();
  if (res.status !== "ready") throw new Error("The NSE universe is still loading or unavailable.");
  const state = readState();
  const { events, next } = evaluateSwingStageChanges(res.payload, state.tracked);
  const seen = new Set(state.sentKeys);
  const fresh = [];
  const nextKeys = [...state.sentKeys];
  for (const e of events) {
    const k = keyOf(e, res.payload.sessionDateKey);
    if (seen.has(k)) continue;
    seen.add(k); nextKeys.push(k); fresh.push(e);
  }
  if (!fresh.length) {
    writeState({ ...state, lastCheckedAt: Date.now(), lastError: null, tracked: next, sentKeys: nextKeys.slice(-DEDUPE_MAX) });
    return { parts: 0, events: 0, message: "No swing stage changes since the last checkpoint." };
  }
  try {
    const parts = await sendTelegram(buildSwingStageMessage(fresh, res.payload));
    writeState({ lastCheckedAt: Date.now(), lastSentAt: Date.now(), lastError: null, tracked: next, sentKeys: nextKeys.slice(-DEDUPE_MAX) });
    return { parts, events: fresh.length };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    writeState({ ...state, lastCheckedAt: Date.now(), lastError: message });
    await reportAlertSendFailure("telegram", "swing stage alert", error);
    throw error;
  }
}

export async function checkSwingStageAlerts(): Promise<void> {
  if (process.env.TELEGRAM_AUTO_SEND !== "1" || !telegramConfig()) return;
  const session = getActiveSession();
  if (session.progress < 0.05) return;
  try {
    const result = await sendSwingStageChangesNow();
    if (result.events) console.info(`[telegram] swing stage changes sent: ${result.events} event(s), ${result.parts} parts`);
  } catch (error) {
    console.error("[telegram] swing stage alert failed:", error instanceof Error ? error.message : error);
    await reportAlertSendFailure("telegram", "swing stage alert (auto)", error);
  }
}
