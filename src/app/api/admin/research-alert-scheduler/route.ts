import { adminSessionFromRequest } from "@/lib/auth-session";
import { readResearchAlertSchedulerHealth } from "@/lib/market/researchAlertSchedulerHealth";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  if (!await adminSessionFromRequest(request)) {
    return Response.json({ error: "Admin access is required." }, { status: 403, headers });
  }
  try {
    return Response.json(await readResearchAlertSchedulerHealth(), { headers });
  } catch (error) {
    console.error("[admin-research-alert-scheduler] health read failed:", error);
    return Response.json(
      { error: "Could not read the research-alert scheduler status. Check server logs and persistent storage." },
      { status: 500, headers },
    );
  }
}
