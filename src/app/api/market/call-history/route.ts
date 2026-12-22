import { historyLastDay } from "@/lib/backtest/historyRefresh";
import { requireAuthDb } from "@/lib/auth-db";
import {
  callHistoryFor,
  loadDailyBars,
  readSignalCallsFromDb,
  recentCallHistory,
  type CallHistoryPayload,
} from "@/lib/signalCalls/callLog";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store" };

/** Read-only call history. Exits are rule replays over finished daily bars, not exit messages that were sent. */
export async function GET(request: Request): Promise<Response> {
  try {
    const rawSymbol = new URL(request.url).searchParams.get("symbol")?.trim().toUpperCase() ?? null;
    if (rawSymbol && !/^[A-Z0-9&.-]{1,20}$/.test(rawSymbol)) {
      return Response.json({ error: "Invalid symbol." }, { status: 400, headers: noStore });
    }
    const db = process.env.DATABASE_URL ? requireAuthDb() : null;
    const calls = await readSignalCallsFromDb(db ?? undefined);
    const cache = new Map<string, ReturnType<typeof loadDailyBars>>();
    const barsFor = (symbol: string) => cache.get(symbol) ?? (cache.set(symbol, loadDailyBars(symbol)), cache.get(symbol)!);
    const nifty = barsFor("NIFTY50");
    const rows = rawSymbol
      ? callHistoryFor(rawSymbol, calls, barsFor, nifty)
      : recentCallHistory(calls.slice(0, 400), 12, barsFor, nifty);
    const payload: CallHistoryPayload = { asOf: historyLastDay(), calls: rows };
    return Response.json(payload, { headers: noStore });
  } catch (error) {
    console.error("[call-history] Failed:", error instanceof Error ? error.message : error);
    return Response.json({ error: "Call history is unavailable." }, { status: 500, headers: noStore });
  }
}
