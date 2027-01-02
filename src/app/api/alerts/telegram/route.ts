import { requireAdminResponse } from "@/lib/auth-session";
import { GET as screenGET } from "@/app/api/market/screen/route";
import type { ScreenScan } from "@/hooks/useScreenScan";
import { getMarketStatus } from "@/lib/market/marketHours";
import { alertStatus, previewAlert, sendAlertNow } from "@/lib/alerts/dailyAlert";
import { buildMorningTelegramPreview, sendMorningTelegramNow } from "@/lib/alerts/morningTelegram";
import { previewStateChanges, sendStateChangeNow, sendStateChangeTest } from "@/lib/alerts/stateChangeScheduler";
import { buildStockAnalysisTelegramMessage } from "@/lib/alerts/stockTelegram";
import { sendTelegram, telegramConfig } from "@/lib/alerts/telegram";
import { getTopPicks } from "@/lib/screen/topPicksResults";
import { getUniverseSnapshot } from "@/lib/market/universeSnapshot";

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  return !origin || !host || new URL(origin).host === host;
}

export async function GET(request: Request) {
  const denied = await requireAdminResponse(request);
  if (denied) return denied;
  try {
    const preview = previewAlert();
    const changes = previewStateChanges();
    let morningPreview: string | null = null;
    let morningPreviewError: string | null = null;
    try {
      morningPreview = (await buildMorningTelegramPreview()).text;
    } catch (error) {
      morningPreviewError = error instanceof Error ? error.message : "Morning brief preview unavailable.";
    }
    return Response.json({
      ...alertStatus(),
      preview: preview.ok ? preview.text : null,
      previewError: preview.ok ? null : preview.reason,
      morningPreview,
      morningPreviewError,
      changesPreview: changes.ok ? changes.text : null,
      changesPreviewError: changes.ok ? null : changes.reason,
    }, { headers: noStore });
  } catch (error) {
    console.error("[telegram] preview failed:", error);
    return Response.json({ ok: false, error: error instanceof Error ? error.message : "Telegram preview unavailable." }, { status: 503, headers: noStore });
  }
}

export async function POST(request: Request) {
  const denied = await requireAdminResponse(request);
  if (denied) return denied;
  if (!sameOrigin(request)) {
    return Response.json({ ok: false, error: "Cross-origin requests are not allowed." }, { status: 403, headers: noStore });
  }
  if (!telegramConfig()) {
    return Response.json({ ok: false, error: "Telegram is not configured. Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID on the app service." }, { status: 503, headers: noStore });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ ok: false, error: "Request body must be valid JSON." }, { status: 400, headers: noStore });
  }
  if (!payload || typeof payload !== "object") {
    return Response.json({ ok: false, error: "Request body must be a JSON object." }, { status: 400, headers: noStore });
  }

  const body = payload as { type?: unknown; symbol?: unknown };
  try {
    if (body.type === "daily") {
      return Response.json({ ok: true, ...(await sendAlertNow()) }, { headers: noStore });
    }
    if (body.type === "morning") {
      return Response.json({ ok: true, ...(await sendMorningTelegramNow()) }, { headers: noStore });
    }
    if (body.type === "changes") {
      return Response.json({ ok: true, ...(await sendStateChangeNow()) }, { headers: noStore });
    }
    if (body.type === "changes_test") {
      return Response.json({ ok: true, ...(await sendStateChangeTest()) }, { headers: noStore });
    }
    if (body.type === "stock" && typeof body.symbol === "string" && /^[A-Z0-9&.-]{1,24}$/i.test(body.symbol.trim())) {
      const scanResponse = await screenGET();
      if (!scanResponse.ok) {
        const detail = await scanResponse.text();
        return Response.json({ ok: false, error: detail || "Current stock analysis is unavailable." }, { status: scanResponse.status, headers: noStore });
      }
      const scan = await scanResponse.json() as ScreenScan;
      const symbol = body.symbol.trim().toUpperCase();
      if (!scan.rows.some((row) => row.symbol === symbol && row.liquid !== false)) {
        return Response.json({ ok: false, error: `No current liquid scan analysis is available for ${symbol}.` }, { status: 404, headers: noStore });
      }
      const topPicks = await getTopPicks(getMarketStatus().isLive ? "live" : "completed");
      if (!topPicks) {
        return Response.json({ ok: false, error: "Traders Adda Picks are unavailable; the stock alert was not sent." }, { status: 503, headers: noStore });
      }
      const historyState = getUniverseSnapshot();
      const dailyHistory = historyState.status === "ready" &&
        historyState.snapshot.completedAt === scan.updatedAt &&
        historyState.snapshot.providerId === scan.source.id
        ? {
            candles: historyState.snapshot.histories.get(symbol) ?? [],
            source: scan.source.label,
          }
        : null;
      const text = buildStockAnalysisTelegramMessage(scan, symbol, topPicks, dailyHistory);
      const parts = await sendTelegram(text);
      return Response.json({ ok: true, symbol, parts }, { headers: noStore });
    }
    return Response.json({ ok: false, error: "Choose type 'daily', 'morning', 'changes', 'changes_test', or provide a valid stock symbol with type 'stock'." }, { status: 400, headers: noStore });
  } catch (error) {
    console.error("[telegram] send failed:", error);
    return Response.json({ ok: false, error: error instanceof Error ? error.message : "Telegram message could not be sent." }, { status: 502, headers: noStore });
  }
}
