"use client";

import { useEffect, useState } from "react";
import { RESULTS_DATES_CACHE_TTL_MS } from "@/lib/market/boardMeetings";

export interface ResultsDates {
  today: string;
  updatedAt: number;
  dates: Record<string, string>;
}

export type ResultsDatesState =
  | { status: "loading" }
  | { status: "available"; data: ResultsDates; stale: boolean; refreshError: string | null }
  | { status: "unavailable"; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isDateKey(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

function isResultsDates(value: unknown): value is ResultsDates {
  if (!isRecord(value) || !isDateKey(value.today) || typeof value.updatedAt !== "number" || !Number.isFinite(new Date(value.updatedAt).getTime()) || !isRecord(value.dates)) {
    return false;
  }
  return Object.values(value.dates).every(isDateKey);
}

/** Upcoming results dates from NSE's board-meeting calendar, refreshed hourly with failures exposed to the UI. */
export function useResultsDates(): ResultsDatesState {
  const [state, setState] = useState<ResultsDatesState>({ status: "loading" });
  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    const load = async () => {
      try {
        const response = await fetch("/api/market/results-dates", { cache: "no-store", signal: controller.signal });
        const body: unknown = await response.json();
        if (!response.ok) {
          const message = isRecord(body) && typeof body.error === "string" ? body.error : `NSE results calendar unavailable (HTTP ${response.status}).`;
          throw new Error(message);
        }
        if (!isResultsDates(body)) throw new Error("NSE results calendar returned invalid data.");
        const now = Date.now();
        if (alive) setState({
          status: "available",
          data: body,
          stale: now < body.updatedAt || now - body.updatedAt > RESULTS_DATES_CACHE_TTL_MS,
          refreshError: null,
        });
      } catch (failure) {
        if (!alive || controller.signal.aborted) return;
        const error = failure instanceof Error ? failure.message : "NSE results calendar request failed.";
        const now = Date.now();
        setState((current) => current.status === "available"
          ? {
            ...current,
            stale: current.stale || now < current.data.updatedAt || now - current.data.updatedAt > RESULTS_DATES_CACHE_TTL_MS,
            refreshError: error,
          }
          : { status: "unavailable", error });
      }
    };
    void load();
    const timer = setInterval(() => void load(), 3_600_000);
    return () => { alive = false; controller.abort(); clearInterval(timer); };
  }, []);
  return state;
}
