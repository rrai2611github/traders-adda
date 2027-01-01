import { requireAuthDb } from "@/lib/auth-db";
import { sessionFromRequest } from "@/lib/auth-session";
import { getResearchEvidenceReport } from "@/lib/signalCalls/researchEvidenceServer";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const session = await sessionFromRequest(request);
  if (!session) return Response.json({ error: "Sign in is required." }, { status: 401, headers: noStore });
  try {
    const report = await getResearchEvidenceReport(requireAuthDb());
    return Response.json(report, { headers: noStore });
  } catch (error) {
    console.error("[research-evidence] scorecard load failed:", error);
    return Response.json({
      error: error instanceof Error ? error.message : "Research scorecard is unavailable.",
    }, { status: 500, headers: noStore });
  }
}
