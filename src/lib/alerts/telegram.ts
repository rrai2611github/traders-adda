/** Minimal Telegram Bot API client for personal alerts. The token never leaves the server. */

const MAX_MESSAGE = 3800; // keep margin under Telegram's hard 4096-char limit

export interface TelegramConfig {
  token: string;
  chatId: string;
}

export function telegramConfig(): TelegramConfig | null {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
  return token && chatId ? { token, chatId } : null;
}

export const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function hardSplit(text: string, max: number): string[] {
  const out: string[] = [];
  let rest = text;
  while (rest.length > max) {
    let cut = rest.lastIndexOf("\n", max);
    if (cut < Math.floor(max * 0.5)) cut = rest.lastIndexOf(" ", max);
    if (cut < Math.floor(max * 0.5)) cut = max;
    const chunk = rest.slice(0, cut);
    if (chunk) out.push(chunk);
    rest = rest.slice(cut).replace(/^\n+/, "");
  }
  if (rest) out.push(rest);
  return out;
}

/** Splits on blank lines, then lines, then hard cuts so each message stays safely under Telegram's limit. */
export function splitMessage(text: string, max = MAX_MESSAGE): string[] {
  const parts: string[] = [];
  let current = "";
  for (const block of text.split("\n\n")) {
    const next = current ? `${current}\n\n${block}` : block;
    if (next.length <= max) {
      current = next;
      continue;
    }
    if (current) { parts.push(current); current = ""; }
    if (block.length <= max) { current = block; continue; }
    for (const line of block.split("\n")) {
      const candidate = current ? `${current}\n${line}` : line;
      if (candidate.length <= max) { current = candidate; continue; }
      if (current) { parts.push(current); current = ""; }
      if (line.length <= max) { current = line; continue; }
      const chunks = hardSplit(line, max);
      for (let i = 0; i < chunks.length; i++) {
        if (i === chunks.length - 1) current = chunks[i];
        else parts.push(chunks[i]);
      }
    }
  }
  if (current) parts.push(current);
  return parts;
}

export interface TelegramChat {
  id: string;
  type: string;
  title?: string;
  username?: string;
}

/** Lists distinct chats that recently sent updates to the bot (including channels where it is an admin). */
export async function discoverTelegramChats(config: TelegramConfig | null = telegramConfig()): Promise<TelegramChat[]> {
  if (!config) throw new Error("Telegram is not configured: set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in .env.local.");
  const response = await fetch(
    `https://api.telegram.org/bot${config.token}/getUpdates?limit=100&allowed_updates=${encodeURIComponent(JSON.stringify(["message", "channel_post"]))}`,
    { signal: AbortSignal.timeout(15_000) },
  );
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { description?: string } | null;
    throw new Error(`Could not list Telegram chats (${response.status}${body?.description ? `: ${body.description}` : ""}).`);
  }
  const body = (await response.json().catch(() => null)) as {
    result?: Array<{ message?: { chat?: Record<string, unknown> }; channel_post?: { chat?: Record<string, unknown> } }>;
  } | null;
  const seen = new Set<string>();
  const chats: TelegramChat[] = [];
  for (const update of body?.result ?? []) {
    const chat = update.message?.chat ?? update.channel_post?.chat;
    if (!chat || typeof chat.id !== "number" || typeof chat.type !== "string") continue;
    const id = String(chat.id);
    if (seen.has(id)) continue;
    seen.add(id);
    chats.push({
      id,
      type: chat.type,
      ...(typeof chat.title === "string" ? { title: chat.title } : {}),
      ...(typeof chat.username === "string" ? { username: chat.username } : {}),
    });
  }
  return chats;
}

/** On failure only, identifies which bot/chat the app actually used (no secrets exposed). */
async function telegramAppIdentity(config: TelegramConfig): Promise<string> {
  try {
    const response = await fetch(`https://api.telegram.org/bot${config.token}/getMe`, {
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return "";
    const body = (await response.json().catch(() => null)) as { result?: { username?: string } } | null;
    return body?.result?.username ? `; app bot=@${body.result.username}` : "";
  } catch { return ""; }
}

export async function sendTelegram(text: string, config: TelegramConfig | null = telegramConfig()): Promise<number> {
  if (!config) throw new Error("Telegram is not configured: set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in .env.local.");
  const parts = splitMessage(text);
  for (const part of parts) {
    const response = await fetch(`https://api.telegram.org/bot${config.token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: config.chatId, text: part, parse_mode: "HTML", disable_web_page_preview: true }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      // Telegram always answers in JSON; an HTML page means a proxy or firewall answered instead.
      if (!response.headers.get("content-type")?.includes("json")) {
        throw new Error(`Could not reach Telegram: this network blocks api.telegram.org (HTTP ${response.status}). Run the app on a network that allows Telegram.`);
      }
      const body = (await response.json().catch(() => null)) as { description?: string } | null;
      const chatTail = config.chatId.replace(/\s/g, "").slice(-4);
      const identity = await telegramAppIdentity(config);
      throw new Error(`Telegram rejected the message (${response.status}${body?.description ? `: ${body.description}` : ""}; app chat_id ends with ${chatTail || "empty"}${identity}).`);
    }
  }
  return parts.length;
}
