import { getUniverseSnapshot } from "@/lib/market/universeSnapshot";
import { getDataSource } from "@/lib/market/engine";
import { getActiveSession, istDateKey } from "@/lib/market/marketHours";
import { EQUITIES } from "@/lib/market/universe";
import { scanUniverse } from "./scan";
import { toSwingStageRow, type SwingStage, type SwingStagesPayload } from "./swingStages";

type SnapshotState = ReturnType<typeof getUniverseSnapshot>;
export type SwingStagesState = { status: "ready"; payload: SwingStagesPayload } | Exclude<SnapshotState, { status: "ready" }>;

export function getSwingStagesResults(): SwingStagesState {
  const state = getUniverseSnapshot();
  if (state.status !== "ready") return state as Exclude<SnapshotState, { status: "ready" }>;
  const session = getActiveSession();
  const scan = scanUniverse(state.snapshot);
  const names = new Map(EQUITIES.map((s) => [s.symbol, s.name]));
  const benchmark = (state.snapshot.benchmark ?? []).filter((c) => {
    const day = istDateKey(c.t);
    return day < session.dateKey || (day === session.dateKey && session.progress === 1);
  });
  const rows = [];
  for (const m of scan.metrics.filter((r) => r.passesFloor)) {
    const done = (scan.candlesBySymbol.get(m.symbol) ?? []).filter((c) => {
      const day = istDateKey(c.t);
      return day < session.dateKey || (day === session.dateKey && session.progress === 1);
    });
    if (done.length < 220) continue;
    const row = toSwingStageRow(m.symbol, names.get(m.symbol) ?? m.symbol, m.price, m.changePercent ?? null, done, benchmark);
    if (row) rows.push(row);
  }
  const rank = (s: SwingStage) => (s === 2 ? 0 : s === 1 ? 1 : s === 3 ? 2 : 3);
  rows.sort((a, b) => rank(a.stage) - rank(b.stage) || (b.rsMansfield ?? -999) - (a.rsMansfield ?? -999) || (a.pivotDistPct ?? 999) - (b.pivotDistPct ?? 999));
  return {
    status: "ready",
    payload: {
      updatedAt: state.snapshot.completedAt,
      sessionDateKey: session.dateKey,
      source: getDataSource(),
      benchmark: "NIFTY 500",
      scanned: rows.length,
      rows,
      unavailable: state.snapshot.unavailable,
      dataQuality: state.snapshot.dataQuality,
      refreshFailure: state.refreshFailure ?? undefined,
    },
  };
}
