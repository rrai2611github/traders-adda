import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getActiveSession } from "@/lib/market/marketHours";
import { type ScannerPayload } from "@/lib/screen/chartinkScans";
import { getScannerResults } from "@/lib/screen/scannerResults";
import { scanDataIssue } from "@/lib/screen/signalTrust";
import { alertPicks } from "./scannerAlert";
import { buildStateChangeMessage, evaluateStateChanges, type StateChangeEvent } from "./stateChangeAlert";
import { sendTelegram, telegramConfig } from "./telegram";

const STATE_FILE = join(process.cwd(), ".cache", "telegram-state-changes.json");

export interface StateChangeFile {
  lastCheckedAt: number | null;
  lastSentAt: number | null;
  lastError: string | null;
  tracked: Record<string, import("./stateChangeAlert").TrackedState>;
}

function emptyState(): StateChangeFile {
  return { lastCheckedAt: null, lastSentAt: null, lastError: null, tracked: {} };
}

export function readStateChangeState(): StateChangeFile {
  try {
    const parsed = JSON.parse(readFileSync(STATE_FILE, "utf8")) as Partial<StateChangeFile>;
    return {
      lastCheckedAt: typeof parsed.lastCheckedAt === "number" ? parsed.lastCheckedAt : null,
      lastSentAt: typeof parsed.lastSentAt === "number" ? parsed.lastSentAt : null,
      lastError: typeof parsed.lastError === "string" ? parsed.lastError : null,
      tracked: parsed.tracked && typeof parsed.tracked === "object" ? parsed.tracked : {},
    };
  } catch {
    return emptyState();
  }
}

function writeStateChangeState(state: StateChangeFile) {
  mkdirSync(join(process.cwd(), ".cache"), { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

function payloadFreshnessIssue(payload: ScannerPayload): string | null {
  return scanDataIssue({
    updatedAt: payload.updatedAt,
    sessionDateKey: payload.sessionDateKey,
    marketOpen: getActiveSession().isLive,
    sourceId: "live",
    dataQuality: payload.dataQuality,
    refreshFailure: payload.refreshFailure,
  }, Date.now());
}

export function stateChangeStatus() {
  const state = readStateChangeState();
  return {
    lastCheckedAt: state.lastCheckedAt,
    lastSentAt: state.lastSentAt,
    lastError: state.lastError,
    trackedCount: Object.keys(state.tracked).length,
  };
}

export function previewStateChanges(): { ok: true; text: string; events: number } | { ok: false; reason: string } {
  const loaded = getScannerResults();
  if (loaded.status !== "ready") return { ok: false, reason: "The NSE universe is still loading or unavailable." };
  const payload = loaded.payload;
  const issue = payloadFreshnessIssue(payload);
  if (issue) return { ok: false, reason: `Skipped: ${issue}` };
  const { events } = evaluateStateChanges(payload, readStateChangeState().tracked);
  return {
    ok: true,
    text: events.length ? buildStateChangeMessage(events, payload) : "No state changes since the last checkpoint.",
    events: events.length,
  };
}

/** Sends only real transitions, then checkpoints them so the same change never repeats. */
export async function sendStateChangeNow(): Promise<{ parts: number; events: number; message?: string }> {
  const loaded = getScannerResults();
  if (loaded.status !== "ready") throw new Error("The NSE universe is still loading or unavailable.");
  const payload = loaded.payload;
  const issue = payloadFreshnessIssue(payload);
  if (issue) return { parts: 0, events: 0, message: `Skipped: ${issue}` };

  const state = readStateChangeState();
  const { events, next } = evaluateStateChanges(payload, state.tracked);
  if (!events.length) {
    writeStateChangeState({ ...state, lastCheckedAt: Date.now(), lastError: null });
    return { parts: 0, events: 0, message: "No state changes since the last checkpoint." };
  }
  try {
    const parts = await sendTelegram(buildStateChangeMessage(events, payload));
    writeStateChangeState({ lastCheckedAt: Date.now(), lastSentAt: Date.now(), lastError: null, tracked: next });
    return { parts, events: events.length };
  } catch (error) {
    // Keep the old checkpoint so the unsent changes remain eligible on the next tick.
    writeStateChangeState({ ...state, lastCheckedAt: Date.now(), lastError: error instanceof Error ? error.message : String(error) });
    throw error;
  }
}

/** Admin test send: a [TEST] sample built from current picks, without changing the checkpoint. */
export async function sendStateChangeTest(): Promise<{ parts: number; events: number }> {
  const loaded = getScannerResults();
  if (loaded.status !== "ready") throw new Error("The NSE universe is still loading or unavailable.");
  const payload = loaded.payload;
  const picks = alertPicks(payload, "buyReady").slice(0, 3);
  if (!picks.length) throw new Error("No Buy ready picks are available to build a test change alert.");
  const events: StateChangeEvent[] = picks.map((pick) => ({
    symbol: pick.row.symbol,
    name: pick.row.name,
    reason: "[TEST] Status changed to Buy ready · short (all checks pass)",
    status: "Buy ready · short",
    price: pick.row.price,
    changePercent: pick.row.changePercent,
    rs: pick.row.rs,
    row: pick.row,
  }));
  const parts = await sendTelegram(buildStateChangeMessage(events, payload, true));
  return { parts, events: events.length };
}

/** Runs on the same 5-minute scheduler as the daily alert, only when auto-send is enabled. */
export async function checkStateChangeAlerts(): Promise<void> {
  if (process.env.TELEGRAM_AUTO_SEND !== "1" || !telegramConfig()) return;
  const session = getActiveSession();
  if (session.progress < 0.05) return;
  try {
    const result = await sendStateChangeNow();
    if (result.events) console.info(`[telegram] state changes sent: ${result.events} event(s), ${result.parts} parts`);
  } catch (error) {
    console.error("[telegram] state-change alert failed:", error instanceof Error ? error.message : error);
  }
}
