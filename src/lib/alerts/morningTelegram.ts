import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getMarketCues } from "@/lib/market/globalCues";
import { getGiftNifty } from "@/lib/market/giftNifty";
import { getIndexContext } from "@/lib/market/indexContext";
import { getActiveSession, isTradingDay } from "@/lib/market/marketHours";
import { getFreshUniverseSnapshot } from "@/lib/market/universeSnapshot";
import { buildMorningBrief, openingBiasWithGift, type MorningBriefIdea } from "@/lib/screen/morningBrief";
import { getScannerResults } from "@/lib/screen/scannerResults";
import { scanDataIssue } from "@/lib/screen/signalTrust";
import { todaysPicks } from "@/lib/screen/todaysPicks";
import { escapeHtml } from "./telegram.ts";
import { sendTelegram, telegramConfig } from "./telegram.ts";
import { RULE, tgFooter, tgHeader, tgMessage, tgSection } from "./telegramFormat.ts";

const STATE_FILE = join(process.cwd(), ".cache", "telegram-morning.json");
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const SEND_FROM_MINUTES = 9 * 60;
const SEND_UNTIL_MINUTES = 9 * 60 + 15;

interface MorningTelegramState {
  lastSentSlotKey: string | null;
  lastSentAt: number | null;
  lastError: string | null;
}

function readState(): MorningTelegramState {
  try {
    return { lastSentSlotKey: null, lastSentAt: null, lastError: null, ...JSON.parse(readFileSync(STATE_FILE, "utf8")) };
  } catch {
    return { lastSentSlotKey: null, lastSentAt: null, lastError: null };
  }
}

function writeState(state: MorningTelegramState) {
  mkdirSync(join(process.cwd(), ".cache"), { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

export function morningTelegramSlotKey(now = Date.now()): string | null {
  if (!isTradingDay(now)) return null;
  const shifted = new Date(now + IST_OFFSET_MS);
  const minutes = shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
  if (minutes < SEND_FROM_MINUTES || minutes >= SEND_UNTIL_MINUTES) return null;
  return `${shifted.toISOString().slice(0, 10)}:morning`;
}

const inr = (value: number) => `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const signed = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(2)}%`;

export function buildMorningTelegramMessage(input: {
  generatedAt: number;
  sessionLabel: string;
  biasLabel: string;
  biasSummary: string;
  giftGapPercent: number | null;
  breadthPercent: number | null;
  ideas: MorningBriefIdea[];
}): string {
  const time = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata", weekday: "short", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(input.generatedAt);
  const breadth = input.breadthPercent == null ? "N/A" : `${input.breadthPercent}%`;
  const gift = input.giftGapPercent == null ? "" : ` · GIFT Nifty ${signed(input.giftGapPercent)}`;

  const ideaLines = input.ideas.length
    ? input.ideas.map((idea, i) => {
        const levels = idea.entry != null && idea.stop != null && idea.target != null
          ? `Entry ${inr(idea.entry)} · SL ${inr(idea.stop)} · T1 ${inr(idea.target)}`
          : "No reference plan (wait)";
        const issue = idea.dataIssue ? `\n   ⚠️ ${escapeHtml(idea.dataIssue)}` : "";
        return `${i + 1}. <b>${escapeHtml(idea.symbol)}</b> · ${escapeHtml(idea.statusLabel)}\n   ${levels}${issue}`;
      }).join("\n")
    : "No Buy-ready stocks on the completed close. Watchlist day.";

  return tgMessage([
    tgHeader("TRADERS ADDA – MORNING BRIEF", [
      `📅 ${escapeHtml(time)} IST · ${escapeHtml(input.sessionLabel)}`,
      `📈 Opening bias: <b>${escapeHtml(input.biasLabel)}</b>${gift}`,
      `🌡 Market breadth: ${breadth}`,
    ]),
    tgSection("🧭", "Market view", escapeHtml(input.biasSummary)),
    tgSection("🔎", "Top stocks to watch", ideaLines),
    RULE,
    "📌 Reference levels only. Buy only above trigger; skip if it gaps above the buy zone. Keep risk small.",
    tgFooter(),
  ]);
}

export async function sendMorningTelegramNow(now = Date.now()): Promise<{ parts: number; slotKey: string | null }> {
  const slotKey = morningTelegramSlotKey(now);
  await getFreshUniverseSnapshot();
  const loaded = getScannerResults("completed");
  if (loaded.status === "warming") throw new Error("The NSE universe is still loading.");
  if (loaded.status === "failed") throw new Error("Market data is unavailable.");
  const payload = loaded.payload;
  const breadth = payload.breadth.percent;
  const top = todaysPicks(payload, 5);
  const sourceIdeas = top.picks.length ? top.picks : top.watch;
  const issue = scanDataIssue({
    updatedAt: payload.updatedAt, sessionDateKey: payload.sessionDateKey,
    marketOpen: getActiveSession(now).isLive, sourceId: "live", dataQuality: payload.dataQuality, refreshFailure: payload.refreshFailure,
  }, now);
  const ideas: MorningBriefIdea[] = sourceIdeas.slice(0, 5).map((pick) => ({
    symbol: pick.symbol, name: pick.name, statusLabel: pick.statusLabel, rating: pick.status === "buy-ready" ? 4 : 2,
    entry: pick.plan.entry, stop: pick.plan.stop, target: pick.plan.target1,
    checks: { passed: 0, total: 0 }, failed: [], dataAsOf: null, dataIssue: issue,
  }));

  let cues;
  try { cues = await getMarketCues(now); } catch { cues = { cues: [], sessions: [], unavailable: ["Overnight global cues"], generatedAt: now }; }
  const [gift, indexContext] = await Promise.all([getGiftNifty(now).catch(() => null), getIndexContext("completed", now).catch(() => null)]);
  const niftyClose = indexContext?.analysis?.NIFTY50 ? payload.breadth.percent != null ? null : null : null; // not needed
  void niftyClose;
  // Use GIFT Nifty move vs previous Nifty close when available, else futures % move.
  const prevNiftyClose = indexContext?.analysis?.NIFTY50 && (indexContext as unknown as { quotes?: Record<string, { previousClose?: number }> }).quotes?.NIFTY50?.previousClose;
  const giftGapPercent = gift
    ? (typeof prevNiftyClose === "number" && prevNiftyClose > 0 ? ((gift.price - prevNiftyClose) / prevNiftyClose) * 100 : gift.changePercent)
    : null;
  const bias = openingBiasWithGift(buildMorningBrief({
    generatedAt: now, sessionLabel: payload.sessionDateKey, cues: cues.cues, sessions: cues.sessions, ideas: [], unavailable: cues.unavailable,
  }).bias, giftGapPercent);

  const prior = readState();
  const text = buildMorningTelegramMessage({
    generatedAt: now, sessionLabel: payload.sessionDateKey, biasLabel: bias.label, biasSummary: bias.summary,
    giftGapPercent, breadthPercent: breadth, ideas,
  });
  try {
    const parts = await sendTelegram(text);
    writeState({ lastSentSlotKey: slotKey, lastSentAt: Date.now(), lastError: null });
    return { parts, slotKey };
  } catch (error) {
    writeState({ ...prior, lastError: error instanceof Error ? error.message : String(error) });
    throw error;
  }
}

export function morningTelegramStatus() {
  return { ...readState(), currentSlot: morningTelegramSlotKey() };
}

export async function checkMorningTelegramAlert(): Promise<void> {
  if (process.env.TELEGRAM_AUTO_SEND !== "1" || !telegramConfig()) return;
  const slotKey = morningTelegramSlotKey();
  if (!slotKey) return;
  const state = readState();
  if (state.lastSentSlotKey === slotKey) return;
  try {
    await sendMorningTelegramNow();
    console.info("[telegram] morning brief sent");
  } catch (error) {
    console.error("[telegram] morning brief failed:", error instanceof Error ? error.message : error);
  }
}
