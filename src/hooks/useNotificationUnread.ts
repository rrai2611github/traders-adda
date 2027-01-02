"use client";

import { useEffect, useState } from "react";

const POLL_MS = 60_000;
const listeners = new Set<(count: number) => void>();
let unreadCount = 0;
let timer: ReturnType<typeof setInterval> | null = null;
let inflight: Promise<number> | null = null;

function emit(count: number) {
  unreadCount = count;
  for (const listener of listeners) listener(count);
}

/** Refreshes the shared unread count; cached across the bell, sidebar, and alerts page. */
export function refreshNotificationUnread(): Promise<number> {
  if (!inflight) {
    inflight = (async () => {
      try {
        const res = await fetch("/api/user/notifications?count=1", { cache: "no-store" });
        if (res.ok) {
          const data = await res.json() as { unreadCount?: number };
          emit(typeof data.unreadCount === "number" ? data.unreadCount : 0);
        }
      } catch {
        // Keep the last known badge rather than disrupting navigation.
      }
      return unreadCount;
    })().finally(() => { inflight = null; });
  }
  return inflight;
}

function startPolling() {
  if (timer) return;
  void refreshNotificationUnread();
  timer = setInterval(() => void refreshNotificationUnread(), POLL_MS);
}

function stopPollingIfIdle() {
  if (listeners.size === 0 && timer) {
    clearInterval(timer);
    timer = null;
  }
}

/** Global unread badge count for signed-in accounts; polls once while any consumer is mounted. */
export function useNotificationUnread(enabled = true): number {
  const [count, setCount] = useState(unreadCount);
  useEffect(() => {
    if (!enabled) return;
    listeners.add(setCount);
    startPolling();
    return () => {
      listeners.delete(setCount);
      stopPollingIfIdle();
    };
  }, [enabled]);
  return enabled ? count : 0;
}
