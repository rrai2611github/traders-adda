import type { Quote } from "./types.ts";

export type QuoteTiming = Pick<Quote, "timestamp" | "source" | "fetchedAt" | "tradeTimestamp" | "timestampBasis">;

export function quoteEntryIssue(quote: QuoteTiming, now: number, maxAge: number): string | null {
  if (quote.source === "mock") return "Simulated quote: new paper entries blocked.";
  const tradeAt = quote.tradeTimestamp === undefined ? quote.source === "fyers" ? null : quote.timestamp : quote.tradeTimestamp;
  if (tradeAt == null || quote.timestampBasis === "session" || quote.timestampBasis === "fetch") {
    return "Trade-time freshness unverified: new paper entries blocked.";
  }
  if (!Number.isFinite(tradeAt) || tradeAt > now) return "Invalid/future trade time: new paper entries blocked.";
  if (now - tradeAt > maxAge) return "Stale quote: new paper entries blocked.";
  return null;
}

/** User-facing name for a stored provider id. Never expose the internal feed name. */
export function marketSourceLabel(id: string | null | undefined): string {
  if (id === "fyers") return "Live broker feed";
  if (id === "yahoo") return "Delayed market feed";
  if (id === "kite") return "Connected broker feed";
  if (id === "mock") return "Simulated feed";
  return "Market data feed";
}

export function quoteSourceLabel(quote: QuoteTiming): string {
  const source = quote.source === "fyers" ? "Live broker feed" : quote.source === "yahoo" ? "Delayed fallback feed" :
    quote.source === "kite" ? "Connected broker feed" : quote.source === "mock" ? "Simulated" : "Source not recorded";
  return `${source} · ${(quote.source === "fyers" && quote.tradeTimestamp == null) || quote.tradeTimestamp === null || quote.timestampBasis === "fetch" || quote.timestampBasis === "session"
    ? "trade-time freshness unverified" : "provider timestamp; latency not guaranteed"}`;
}
