import type { Metadata } from "next";
import { AuthForm, type LoginPreview } from "@/components/auth/AuthForm";
import { getDataSource } from "@/lib/market/engine";
import { EQUITIES } from "@/lib/market/universe";
import { getUniverseSnapshot } from "@/lib/market/universeSnapshot";
import { movingAverageBreadth } from "@/lib/screen/breadth";
import { scanUniverse } from "@/lib/screen/scan";
import { buildTopPicks } from "@/lib/screen/topPicks";
import { getWeeklyTop5 } from "@/lib/screen/weeklyTop5Results";

const NAME_BY_SYMBOL = new Map(EQUITIES.map((e) => [e.symbol, e.name]));

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sign in · Traders Adda",
  description: "Sign in to the Traders Adda NSE research workspace: scans, trade plans and a rule-based stock assistant.",
};

function getLoginPreview(): LoginPreview | null {
  try {
    const state = getUniverseSnapshot();
    if (state.status !== "ready") return null;
    const scan = scanUniverse(state.snapshot);
    const eligible = scan.metrics.filter((m) => m.passesFloor);
    const breadth50 = movingAverageBreadth(eligible, "vs50").percent;
    const top5 = getWeeklyTop5("completed");
    const picks = top5.status === "ready" ? buildTopPicks(eligible, top5.payload.picks) : [];
    const actionable = picks.filter((p) => p.tag === "ready" || p.tag === "broke").slice(0, 6);
    const source = picks.length > 0 ? (actionable.length > 0 ? actionable : picks).slice(0, 10) : [];
    const items = source.map((p) => ({
      symbol: p.symbol,
      name: p.name ?? p.symbol,
      status: p.tag === "ready" ? "Ready" : p.tag === "broke" ? "Just broke out" : p.tag === "extended" ? "Extended" : "Watch",
      tone: (p.tag === "ready" ? "good" : p.tag === "broke" ? "info" : p.tag === "extended" ? "warn" : "muted") as "good" | "info" | "warn" | "muted",
      rs: Math.round(p.rs),
      price: p.price,
    }));

    // Fallback: strongest RS leaders from the live scan when curated picks aren't available yet.
    const fallback = items.length === 0
      ? eligible
          .filter((m) => m.rs != null && m.price > 0 && m.passesFloor && m.stage !== "played-out")
          .sort((a, b) => (b.rs ?? 0) - (a.rs ?? 0) || a.symbol.localeCompare(b.symbol))
          .slice(0, 10)
          .map((m) => ({
            symbol: m.symbol,
            name: NAME_BY_SYMBOL.get(m.symbol) ?? m.symbol,
            status: m.stage === "breakout" ? "Breakout" : m.stage === "forming" ? "Forming" : "Strong trend",
            tone: (m.stage === "breakout" ? "good" : m.stage === "forming" ? "info" : "muted") as "good" | "info" | "warn" | "muted",
            rs: Math.round(m.rs ?? 0),
            price: m.price,
          }))
      : items;

    if (fallback.length === 0) return null;
    const sourceMeta = getDataSource();
    return {
      title: picks.length > 0 ? "Traders Adda Picks (live scan)" : "Top research picks (live scan)",
      subtitle: picks.length > 0 ? "Strong setups surfaced by our daily NSE scan." : "Highest-rated stocks from our daily NSE scan.",
      asOf: new Date(state.snapshot.completedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }),
      source: sourceMeta.label,
      breadth50,
      items: fallback.slice(0, 10),
    };
  } catch {
    return null;
  }
}

export default function LoginPage() {
  const googleEnabled = Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim());
  const preview = getLoginPreview();
  return <AuthForm googleEnabled={googleEnabled} preview={preview} />;
}
