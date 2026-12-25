import { marketProviderErrorResponse, universeWarmingResponse } from "@/lib/market/apiErrors";
import { getSwingStagesResults } from "@/lib/screen/swingStagesResults";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const state = getSwingStagesResults();
    if (state.status === "warming") return universeWarmingResponse(state.progress);
    if (state.status === "failed") return marketProviderErrorResponse(state.error);
    return Response.json(state.payload, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[swing-stages] Analysis failed:", error);
    return marketProviderErrorResponse(error);
  }
}
