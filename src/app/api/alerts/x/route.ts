import { requireAdminResponse } from "@/lib/auth-session";
import { GET as screenGET } from "@/app/api/market/screen/route";
import type { ScreenScan } from "@/hooks/useScreenScan";
import { getMarketStatus } from "@/lib/market/marketHours";
import { previewAlert } from "@/lib/alerts/dailyAlert";
import { buildMorningTelegramPreview } from "@/lib/alerts/morningTelegram";
import { previewStateChanges } from "@/lib/alerts/stateChangeScheduler";
import { previewSwingStageChanges } from "@/lib/alerts/swingStageScheduler";
import { buildStockAnalysisTelegramMessage } from "@/lib/alerts/stockTelegram";
import { buildXPostDrafts } from "@/lib/alerts/xDraft";
import { getTopPicks } from "@/lib/screen/topPicksResults";
import { getUniverseSnapshot } from "@/lib/market/universeSnapshot";

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

function errorResponse(error: string, status: number): Response {
  return Response.json({ ok: false, error }, { status, headers: noStore });
}

export async function GET(request: Request) {
  const denied = await requireAdminResponse(request);
  if (denied) return denied;

  const params = new URL(request.url).searchParams;
  const type = params.get("type");
  if (type !== "daily" && type !== "morning" && type !== "changes" && type !== "swing" && type !== "stock") {
    return errorResponse("Choose daily, morning, changes, swing, or stock.", 400);
  }
  const requestedSymbol = params.get("symbol")?.trim() ?? "";
  if (type === "stock" && !/^[A-Z0-9&.-]{1,24}$/i.test(requestedSymbol)) {
    return errorResponse("Provide a valid stock symbol for the individual stock alert.", 400);
  }

  try {
    let text: string;
    let symbol: string | undefined;

    if (type === "daily") {
      const preview = previewAlert();
      if (!preview.ok) return errorResponse(preview.reason, 503);
      text = preview.text;
    } else if (type === "morning") {
      text = (await buildMorningTelegramPreview()).text;
    } else if (type === "changes") {
      const preview = previewStateChanges();
      if (!preview.ok) return errorResponse(preview.reason, 503);
      if (!preview.events) return errorResponse(preview.text, 409);
      text = preview.text;
    } else if (type === "swing") {
      const preview = previewSwingStageChanges();
      if (!preview.ok) return errorResponse(preview.reason, 503);
      if (!preview.events) return errorResponse(preview.text, 409);
      text = preview.text;
    } else {
      const scanResponse = await screenGET();
      if (!scanResponse.ok) {
        const detail = await scanResponse.text();
        return errorResponse(detail || "Current stock analysis is unavailable.", scanResponse.status);
      }
      const scan = await scanResponse.json() as ScreenScan;
      symbol = requestedSymbol.toUpperCase();
      if (!scan.rows.some((row) => row.symbol === symbol && row.liquid !== false)) {
        return errorResponse(`No current liquid scan analysis is available for ${symbol}.`, 404);
      }
      const topPicks = await getTopPicks(getMarketStatus().isLive ? "live" : "completed");
      if (!topPicks) return errorResponse("Traders Adda Picks are unavailable; the X draft was not created.", 503);
      const historyState = getUniverseSnapshot();
      const dailyHistory = historyState.status === "ready" &&
        historyState.snapshot.completedAt === scan.updatedAt &&
        historyState.snapshot.providerId === scan.source.id
        ? {
            candles: historyState.snapshot.histories.get(symbol) ?? [],
            source: scan.source.label,
          }
        : null;
      text = buildStockAnalysisTelegramMessage(scan, symbol, topPicks, dailyHistory);
    }

    const posts = buildXPostDrafts(text);
    return Response.json({
      ok: true,
      type,
      ...(symbol ? { symbol } : {}),
      posts,
      postCount: posts.length,
    }, { headers: noStore });
  } catch (error) {
    console.error("[x-draft] preview failed:", error);
    return errorResponse(error instanceof Error ? error.message : "Could not prepare the X alert draft.", 503);
  }
}
