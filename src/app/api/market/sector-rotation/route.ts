import { marketProviderErrorResponse, universeWarmingResponse } from "@/lib/market/apiErrors";
import { getDataSource } from "@/lib/market/engine";
import { getActiveSession } from "@/lib/market/marketHours";
import { EQUITIES } from "@/lib/market/universe";
import { getUniverseSnapshot } from "@/lib/market/universeSnapshot";
import { buildSectorRotation, type SectorRotationResult } from "@/lib/screen/sectorRotation";

export const dynamic = "force-dynamic";

let cache: { key: string; result: SectorRotationResult } | null = null;

export async function GET() {
  try {
    const state = getUniverseSnapshot();
    if (state.status === "warming") return universeWarmingResponse(state.progress);
    if (state.status === "failed") return marketProviderErrorResponse(state.error);

    const { snapshot } = state;
    const session = getActiveSession();
    const key = `${snapshot.id}:${snapshot.providerId}:${session.dateKey}:${session.isLive ? "open" : "closed"}`;
    if (!cache || cache.key !== key) {
      cache = {
        key,
        result: buildSectorRotation({
          equities: EQUITIES,
          histories: snapshot.histories,
          turnoverCr: snapshot.turnoverCr,
          benchmark: snapshot.benchmark,
          sessionDateKey: session.dateKey,
          currentSessionIsLive: session.isLive,
        }),
      };
    }

    return Response.json({
      updatedAt: snapshot.completedAt,
      source: getDataSource(),
      sessionDateKey: snapshot.sessionDateKey,
      currentSessionIsLive: session.isLive,
      stale: snapshot.sessionDateKey !== session.dateKey,
      refreshing: state.refreshing,
      dataQuality: snapshot.dataQuality,
      refreshFailure: state.refreshFailure,
      ...cache.result,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[sector-rotation] Failed:", error);
    return marketProviderErrorResponse(error);
  }
}
