import { getActiveSession, isTradingDay, istDateKey } from "../market/marketHours.ts";
import type { UniverseSnapshot } from "../market/universeSnapshot";
import type { PlanOutcomeMilestone, PlanOutcomeReview, UserPlan } from "./plans";

const REVIEW_SESSIONS = [5, 20, 60] as const;
const percentChange = (latest: number, initial: number) => Math.round(((latest / initial) - 1) * 10_000) / 100;

export function latestCompletedSessionDate(snapshot: Pick<UniverseSnapshot, "benchmark" | "histories">, now = Date.now()): string | null {
  const active = getActiveSession(now);
  const dates = new Set<string>();
  for (const candle of snapshot.benchmark ?? []) dates.add(istDateKey(candle.t));
  for (const candles of snapshot.histories.values()) {
    const latest = candles[candles.length - 1];
    if (latest) dates.add(istDateKey(latest.t));
  }
  const completed = [...dates].filter((date) => active.isLive ? date < active.dateKey : date <= active.dateKey);
  const sorted = completed.sort();
  return sorted[sorted.length - 1] ?? null;
}

export function expectedLastCompletedSessionDate(now = Date.now()): string | null {
  const active = getActiveSession(now);
  if (!active.isLive) return active.dateKey;
  const activeDay = Date.parse(`${active.dateKey}T12:00:00+05:30`);
  for (let offset = 1; offset <= 10; offset += 1) {
    const timestamp = activeDay - offset * 86_400_000;
    if (isTradingDay(timestamp)) return istDateKey(timestamp);
  }
  return null;
}

export function reviewPlanOutcomes(
  plan: UserPlan,
  snapshot: UniverseSnapshot,
  completedThroughSessionDate: string | null,
  stale: boolean,
): PlanOutcomeReview | null {
  const saved = plan.analysisSnapshot;
  if (!saved) return null;

  const history = snapshot.providerId === "mock" ? [] : snapshot.histories.get(plan.symbol) ?? [];
  const future = history
    .filter((candle) => {
      const date = istDateKey(candle.t);
      return date > saved.sessionDateKey && completedThroughSessionDate != null && date <= completedThroughSessionDate;
    })
    .sort((a, b) => a.t - b.t);
  const benchmarkByDate = new Map(
    (snapshot.benchmark ?? []).map((candle) => [istDateKey(candle.t), candle.close]),
  );

  const milestones: PlanOutcomeMilestone[] = REVIEW_SESSIONS.map((sessions) => {
    if (!history.length) {
      return {
        sessions,
        observedSessions: 0,
        state: "unavailable",
        asOfSessionDate: null,
        stockReturnPercent: null,
        benchmarkReturnPercent: null,
        relativeReturnPercent: null,
        levelTouches: null,
      };
    }
    if (future.length < sessions) {
      return {
        sessions,
        observedSessions: future.length,
        state: "pending",
        asOfSessionDate: future.length ? istDateKey(future[future.length - 1].t) : null,
        stockReturnPercent: null,
        benchmarkReturnPercent: null,
        relativeReturnPercent: null,
        levelTouches: null,
      };
    }

    const window = future.slice(0, sessions);
    const last = window[window.length - 1];
    const stockReturnPercent = percentChange(last.close, saved.inputs.close);
    const benchmarkClose = benchmarkByDate.get(istDateKey(last.t));
    const benchmarkReturnPercent = saved.benchmarkPrice != null && benchmarkClose != null
      ? percentChange(benchmarkClose, saved.benchmarkPrice)
      : null;
    const trigger = plan.triggerPrice;
    const stop = plan.stopPrice;
    const target1 = plan.target1Price;
    const target2 = plan.target2Price;
    return {
      sessions,
      observedSessions: sessions,
      state: "ready",
      asOfSessionDate: istDateKey(last.t),
      stockReturnPercent,
      benchmarkReturnPercent,
      relativeReturnPercent: benchmarkReturnPercent == null ? null : Math.round((stockReturnPercent - benchmarkReturnPercent) * 100) / 100,
      levelTouches: {
        entry: trigger != null && window.some((candle) => candle.high >= trigger),
        stop: stop != null && window.some((candle) => candle.low <= stop),
        target1: target1 != null && window.some((candle) => candle.high >= target1),
        target2: target2 != null && window.some((candle) => candle.high >= target2),
        ambiguousSameSession: stop != null && window.some((candle) =>
          candle.low <= stop && (
            (target1 != null && candle.high >= target1)
            || (target2 != null && candle.high >= target2)
          ),
        ),
      },
    };
  });

  return {
    snapshotAsOf: snapshot.completedAt,
    latestCompletedSessionDate: future.length ? istDateKey(future[future.length - 1].t) : saved.sessionDateKey,
    stale,
    milestones,
  };
}
