"use client";

import { useEffect, useState } from "react";
import type { CallHistoryPayload } from "@/lib/signalCalls/callLog";

/** Saved calls for one stock, or the newest calls across stocks when no symbol is given. */
export function useCallHistory(symbol: string | null) {
  const [data, setData] = useState<CallHistoryPayload | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const url = symbol
      ? `/api/market/call-history?symbol=${encodeURIComponent(symbol)}`
      : "/api/market/call-history";
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setData(null);
    const load = async () => {
      try {
        const response = await fetch(url, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const payload = (await response.json()) as CallHistoryPayload;
        if (alive) {
          setData(payload);
          setFailed(false);
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error("[call-history] Refresh failed:", error instanceof Error ? error.message : error);
        if (alive) setFailed(true);
      } finally {
        if (alive) timer = setTimeout(load, 5 * 60_000);
      }
    };
    void load();
    return () => {
      alive = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [symbol]);

  return { data, failed };
}
