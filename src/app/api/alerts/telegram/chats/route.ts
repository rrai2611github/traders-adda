import { requireAdminResponse } from "@/lib/auth-session";
import { discoverTelegramChats, sendTelegram, telegramConfig } from "@/lib/alerts/telegram";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store" };

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  return !origin || !host || new URL(origin).host === host;
}

/** Admin helper: lists chats/channels the bot can see, and sends a test message to a chosen chat ID. */
export async function GET(request: Request) {
  const denied = await requireAdminResponse(request);
  if (denied) return denied;
  const config = telegramConfig();
  try {
    const chats = await discoverTelegramChats(config);
    return Response.json({
      configured: config != null,
      currentChatIdTail: config?.chatId.replace(/\s/g, "").slice(-4) ?? null,
      chats,
    }, { headers: noStore });
  } catch (error) {
    return Response.json({
      ok: false,
      error: error instanceof Error ? error.message : "Could not list Telegram chats.",
    }, { status: 502, headers: noStore });
  }
}

export async function POST(request: Request) {
  const denied = await requireAdminResponse(request);
  if (denied) return denied;
  if (!sameOrigin(request)) return Response.json({ ok: false, error: "Cross-origin requests are not allowed." }, { status: 403, headers: noStore });
  const config = telegramConfig();
  if (!config) return Response.json({ ok: false, error: "Telegram is not configured." }, { status: 503, headers: noStore });

  let body: { chatId?: unknown };
  try { body = await request.json() as { chatId?: unknown }; } catch {
    return Response.json({ ok: false, error: "Invalid JSON body." }, { status: 400, headers: noStore });
  }
  const chatId = typeof body.chatId === "string" ? body.chatId.trim() : "";
  if (!/^-?\d{5,20}$/.test(chatId)) {
    return Response.json({ ok: false, error: "Enter a valid numeric chat ID." }, { status: 400, headers: noStore });
  }
  try {
    const parts = await sendTelegram("[TEST] Traders Adda Telegram delivery check.", { ...config, chatId });
    return Response.json({ ok: true, chatId, parts }, { headers: noStore });
  } catch (error) {
    return Response.json({
      ok: false,
      error: error instanceof Error ? error.message : "Telegram test send failed.",
    }, { status: 502, headers: noStore });
  }
}
