import type { Candle } from "@/lib/market/types";
import type { ChartTimeframe } from "./aggregate";

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function periodKey(timestamp: number, timeframe: ChartTimeframe) {
  const date = new Date(timestamp + IST_OFFSET_MS);
  if (timeframe === "D") return date.toISOString().slice(0, 10);
  if (timeframe === "M") return `${date.getUTCFullYear()}-${date.getUTCMonth()}`;

  const weekday = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() - weekday + 1);
  return date.toISOString().slice(0, 10);
}

export interface RelativePerformance {
  primary: Array<number | null>;
  benchmark: Array<number | null>;
  hasData: boolean;
}

export function relativePerformance(
  primary: Candle[],
  benchmark: Candle[],
  timeframe: ChartTimeframe,
): RelativePerformance {
  const benchmarkByPeriod = new Map(benchmark.map((bar) => [periodKey(bar.t, timeframe), bar]));
  const validClose = (value: number) => Number.isFinite(value) && value > 0;
  const firstCommonIndex = primary.findIndex((bar) => {
    const peer = benchmarkByPeriod.get(periodKey(bar.t, timeframe));
    return validClose(bar.close) && peer != null && validClose(peer.close);
  });

  const empty = (): RelativePerformance => ({
    primary: primary.map(() => null),
    benchmark: primary.map(() => null),
    hasData: false,
  });
  if (firstCommonIndex < 0) return empty();

  const firstPrimary = primary[firstCommonIndex];
  if (!firstPrimary) return empty();
  const firstBenchmark = benchmarkByPeriod.get(periodKey(firstPrimary.t, timeframe));
  if (!firstBenchmark) return empty();

  let commonPeriods = 0;
  for (let index = firstCommonIndex; index < primary.length; index += 1) {
    const bar = primary[index];
    const peer = benchmarkByPeriod.get(periodKey(bar.t, timeframe));
    if (peer && validClose(bar.close) && validClose(peer.close)) commonPeriods += 1;
  }
  if (commonPeriods < 2) return empty();

  return {
    primary: primary.map((bar, index) => {
      const peer = benchmarkByPeriod.get(periodKey(bar.t, timeframe));
      return index >= firstCommonIndex && peer && validClose(bar.close) && validClose(peer.close)
        ? (bar.close / firstPrimary.close) * 100
        : null;
    }),
    benchmark: primary.map((bar, index) => {
      const peer = benchmarkByPeriod.get(periodKey(bar.t, timeframe));
      return index >= firstCommonIndex && peer && validClose(bar.close) && validClose(peer.close)
        ? (peer.close / firstBenchmark.close) * 100
        : null;
    }),
    hasData: true,
  };
}
