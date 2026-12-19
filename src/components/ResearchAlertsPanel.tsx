"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ScreenScan } from "@/hooks/useScreenScan";
import type { SavedScan } from "@/lib/screen/stockScreener";
import type {
  PriceThresholdAlert,
  ResearchAlertEvaluationStatus,
  UserResearchAlertEvent,
  UserResearchAlertPreferences,
} from "@/lib/user-research-alerts";

interface ResearchAlertResponse {
  preferences: UserResearchAlertPreferences;
  savedScans: SavedScan[];
  events: UserResearchAlertEvent[];
  lastEvaluatedSessionDate: string | null;
  error?: string;
}

const EMPTY_PREFERENCES: UserResearchAlertPreferences = {
  watchlistNewHigh: false,
  watchlistBreakout: false,
  top10Changes: false,
  savedScreenNames: [],
  priceThresholds: [],
};

function alertEvaluationMessage(
  scan: ScreenScan | null,
  status: ResearchAlertEvaluationStatus | null | undefined,
): string {
  if (!scan) return "Waiting for the market scan.";
  if (scan.marketOpen) return "Alerts are checked only after the market closes.";
  if (status?.skippedReason) return status.skippedReason;
  if (status?.evaluated) return `Checked against the completed scan for ${status.sessionDateKey}.`;
  return "Waiting for a complete, quality-checked scan for this session.";
}

function AlertToggle({
  checked,
  label,
  detail,
  onChange,
  disabled,
}: {
  checked: boolean;
  label: string;
  detail: string;
  onChange: (checked: boolean) => void;
  disabled: boolean;
}) {
  return (
    <label className="flex items-start gap-3 rounded-xl border border-border bg-surface p-3">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-1 accent-emerald-700"
      />
      <span>
        <span className="block text-sm font-bold text-foreground">{label}</span>
        <span className="mt-0.5 block text-xs leading-5 text-muted">{detail}</span>
      </span>
    </label>
  );
}

export function ResearchAlertsPanel({
  symbols,
  scan,
}: {
  symbols: string[];
  scan: ScreenScan | null;
}) {
  const [preferences, setPreferences] = useState<UserResearchAlertPreferences>(EMPTY_PREFERENCES);
  const [savedPreferences, setSavedPreferences] = useState<UserResearchAlertPreferences>(EMPTY_PREFERENCES);
  const [savedScans, setSavedScans] = useState<SavedScan[]>([]);
  const [events, setEvents] = useState<UserResearchAlertEvent[]>([]);
  const [lastEvaluatedSessionDate, setLastEvaluatedSessionDate] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [missingSavedScreens, setMissingSavedScreens] = useState<string[]>([]);
  const [symbolInput, setSymbolInput] = useState("");
  const [directionInput, setDirectionInput] = useState<"above" | "below">("above");
  const [priceInput, setPriceInput] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const hasUnsavedChanges = useRef(false);

  const applyAlertResponse = useCallback((result: ResearchAlertResponse) => {
    const availableScreenNames = new Set(result.savedScans.map((scan) => scan.name.toLowerCase()));
    const missing = result.preferences.savedScreenNames.filter((name) => !availableScreenNames.has(name.toLowerCase()));
    setMissingSavedScreens(missing);
    if (!hasUnsavedChanges.current) {
      setPreferences({
        ...result.preferences,
        savedScreenNames: result.preferences.savedScreenNames.filter((name) => availableScreenNames.has(name.toLowerCase())),
      });
      setSavedPreferences(result.preferences);
    }
    setSavedScans(result.savedScans);
    setEvents(result.events);
    setLastEvaluatedSessionDate(result.lastEvaluatedSessionDate);
    setLoaded(true);
    setError(null);
  }, []);

  const loadAlerts = useCallback(async () => {
    const response = await fetch("/api/user/research-alerts", { cache: "no-store" });
    const result = await response.json() as ResearchAlertResponse;
    if (!response.ok) throw new Error(result.error ?? `Could not load alerts (${response.status}).`);
    applyAlertResponse(result);
  }, [applyAlertResponse]);

  useEffect(() => {
    let active = true;
    void fetch("/api/user/research-alerts", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json() as ResearchAlertResponse;
        if (!response.ok) throw new Error(result.error ?? `Could not load alerts (${response.status}).`);
        return result;
      })
      .then((result) => {
        if (active) applyAlertResponse(result);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load research alerts.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [applyAlertResponse, scan?.sessionDateKey, scan?.updatedAt]);

  const dirty = useMemo(
    () => JSON.stringify(preferences) !== JSON.stringify(savedPreferences),
    [preferences, savedPreferences],
  );
  const unreadCount = events.filter((item) => item.readAt === null).length;
  const trackedSymbols = useMemo(() => [...new Set(symbols)].sort(), [symbols]);
  const evaluationStatus = scan?.researchAlertEvaluation;

  const updatePreferences = (update: (current: UserResearchAlertPreferences) => UserResearchAlertPreferences) => {
    setPreferences((current) => {
      const next = update(current);
      hasUnsavedChanges.current = JSON.stringify(next) !== JSON.stringify(savedPreferences);
      return next;
    });
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/user/research-alerts", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferences }),
      });
      const result = await response.json() as { preferences?: UserResearchAlertPreferences; error?: string };
      if (!response.ok || !result.preferences) {
        throw new Error(result.error ?? `Could not save alerts (${response.status}).`);
      }
      setPreferences(result.preferences);
      setSavedPreferences(result.preferences);
      hasUnsavedChanges.current = false;
      setMissingSavedScreens([]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save research alerts.");
    } finally {
      setSaving(false);
    }
  };

  const addThreshold = () => {
    const symbol = symbolInput.trim().toUpperCase().replace(/^NSE:/, "");
    const price = Number(priceInput);
    if (!symbol || !Number.isFinite(price) || price <= 0) {
      setFormError("Enter a stock symbol and a closing price greater than zero.");
      return;
    }
    if (preferences.priceThresholds.length >= 20) {
      setFormError("You can create at most 20 closing-price alerts.");
      return;
    }
    const threshold: PriceThresholdAlert = {
      id: crypto.randomUUID(),
      symbol,
      direction: directionInput,
      price,
    };
    updatePreferences((current) => ({ ...current, priceThresholds: [...current.priceThresholds, threshold] }));
    setSymbolInput("");
    setPriceInput("");
    setFormError(null);
  };

  const markAllRead = async () => {
    setError(null);
    try {
      const response = await fetch("/api/user/research-alerts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ markAllRead: true }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? `Could not mark alerts as read (${response.status}).`);
      await loadAlerts();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not mark alerts as read.");
    }
  };

  return (
    <section className="border-b border-border bg-raised/50 px-5 py-4" aria-labelledby="research-alerts-title">
      <div className="mx-auto max-w-[1500px]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="research-alerts-title" className="text-base font-black text-foreground">Research alerts</h2>
            <p
              role={evaluationStatus?.error ? "alert" : undefined}
              className={`mt-1 max-w-3xl text-xs leading-5 ${evaluationStatus?.error ? "text-rose-700" : evaluationStatus?.skippedReason ? "text-amber-700" : "text-muted"}`}
            >
              {evaluationStatus?.error ?? alertEvaluationMessage(scan, evaluationStatus)}
              {" "}Completed post-close scans are checked server-side even if you are away. In-app only; no email, trading-rule changes, or orders.
            </p>
            {!scan?.marketOpen && !scan?.researchAlertEvaluation && lastEvaluatedSessionDate && (
              <p className="mt-1 text-[11px] text-muted">Last completed evaluation: {lastEvaluatedSessionDate}</p>
            )}
          </div>
          <div className="flex items-center gap-2">
            {unreadCount > 0 && (
              <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-800">
                {unreadCount} new
              </span>
            )}
            {unreadCount > 0 && (
              <button type="button" onClick={() => void markAllRead()} className="ui-toolbar-button">
                Mark all read
              </button>
            )}
          </div>
        </div>

        {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}
        {loading ? (
          <p className="mt-3 text-sm text-muted">Loading account alerts…</p>
        ) : (
          <>
            <div className="mt-4 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
              <AlertToggle
                checked={preferences.watchlistNewHigh}
                label="New 52-week closing highs"
                detail="Watchlist stocks closing above their previous 251 completed-session closing highs."
                disabled={!loaded || saving}
                onChange={(watchlistNewHigh) => updatePreferences((current) => ({ ...current, watchlistNewHigh }))}
              />
              <AlertToggle
                checked={preferences.watchlistBreakout}
                label="Confirmed breakouts"
                detail="Watchlist stocks with a confirmed breakout in the completed scan."
                disabled={!loaded || saving}
                onChange={(watchlistBreakout) => updatePreferences((current) => ({ ...current, watchlistBreakout }))}
              />
              <AlertToggle
                checked={preferences.top10Changes}
                label="Top 10 research-list changes"
                detail="Stocks entering or leaving the Top 10 technical-checklist list."
                disabled={!loaded || saving}
                onChange={(top10Changes) => updatePreferences((current) => ({ ...current, top10Changes }))}
              />
            </div>

            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-border bg-surface p-3">
                <h3 className="text-sm font-bold text-foreground">Saved-screen changes</h3>
                <p className="mt-1 text-xs text-muted">Get a notice when a stock enters or leaves a saved screen.</p>
                {missingSavedScreens.length > 0 && (
                  <p className="mt-2 text-xs text-amber-700">
                    These saved screens were removed: {missingSavedScreens.join(", ")}. Save settings to clear their alerts.
                  </p>
                )}
                {savedScans.length ? (
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {savedScans.map((savedScan) => (
                      <label key={savedScan.name} className="flex items-center gap-2 text-sm text-foreground">
                        <input
                          type="checkbox"
                          checked={preferences.savedScreenNames.some((name) => name.toLowerCase() === savedScan.name.toLowerCase())}
                          disabled={!loaded || saving}
                          onChange={(inputEvent) => updatePreferences((current) => ({
                            ...current,
                            savedScreenNames: inputEvent.target.checked
                              ? [...current.savedScreenNames.filter((name) => name.toLowerCase() !== savedScan.name.toLowerCase()), savedScan.name]
                              : current.savedScreenNames.filter((name) => name.toLowerCase() !== savedScan.name.toLowerCase()),
                          }))}
                          className="accent-emerald-700"
                        />
                        <span className="truncate">{savedScan.name}</span>
                      </label>
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-muted">Save a screen in Stock Screener to enable membership alerts.</p>
                )}
              </div>

              <div className="rounded-xl border border-border bg-surface p-3">
                <h3 className="text-sm font-bold text-foreground">Closing-price thresholds</h3>
                <p className="mt-1 text-xs text-muted">Alert when a completed close crosses your selected price.</p>
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <label className="min-w-[120px] flex-1 text-xs font-bold text-muted">
                    Symbol
                    <input
                      list="research-alert-symbols"
                      value={symbolInput}
                      disabled={!loaded || saving}
                      onChange={(inputEvent) => setSymbolInput(inputEvent.target.value)}
                      placeholder="RELIANCE"
                      className="mt-1 w-full rounded-lg border border-border bg-surface px-2.5 py-2 text-sm text-foreground"
                    />
                    <datalist id="research-alert-symbols">
                      {trackedSymbols.map((symbol) => <option key={symbol} value={symbol} />)}
                    </datalist>
                  </label>
                  <label className="text-xs font-bold text-muted">
                    Direction
                    <select
                      value={directionInput}
                      disabled={!loaded || saving}
                      onChange={(inputEvent) => setDirectionInput(inputEvent.target.value as "above" | "below")}
                      className="mt-1 block rounded-lg border border-border bg-surface px-2.5 py-2 text-sm text-foreground"
                    >
                      <option value="above">Closes above</option>
                      <option value="below">Closes below</option>
                    </select>
                  </label>
                  <label className="w-28 text-xs font-bold text-muted">
                    Price (₹)
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={priceInput}
                      disabled={!loaded || saving}
                      onChange={(inputEvent) => setPriceInput(inputEvent.target.value)}
                      className="mt-1 w-full rounded-lg border border-border bg-surface px-2.5 py-2 text-sm text-foreground"
                    />
                  </label>
                  <button type="button" disabled={!loaded || saving} onClick={addThreshold} className="ui-toolbar-button disabled:opacity-50">
                    Add
                  </button>
                </div>
                {formError && <p role="alert" className="mt-2 text-xs text-rose-700">{formError}</p>}
                {preferences.priceThresholds.length > 0 && (
                  <ul className="mt-3 space-y-2">
                    {preferences.priceThresholds.map((threshold) => (
                      <li key={threshold.id} className="flex items-center justify-between gap-3 rounded-lg bg-raised px-3 py-2 text-xs">
                        <span className="font-bold text-foreground">
                          {threshold.symbol} closes {threshold.direction} ₹{threshold.price}
                        </span>
                        <button
                          type="button"
                          disabled={!loaded || saving}
                          onClick={() => updatePreferences((current) => ({
                            ...current,
                            priceThresholds: current.priceThresholds.filter((item) => item.id !== threshold.id),
                          }))}
                          className="font-bold text-rose-700 hover:underline disabled:opacity-50"
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-muted">Alerts compare complete, quality-checked closes; if scan data is missing or stale, trigger generation is paused.</p>
              <button
                type="button"
                disabled={!loaded || !dirty || saving}
                onClick={() => void save()}
                className="ui-toolbar-button bg-emerald-700 text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving ? "Saving…" : "Save alert settings"}
              </button>
            </div>

            <div className="mt-4 border-t border-border pt-3">
              <h3 className="text-sm font-bold text-foreground">Trigger history</h3>
              {events.length ? (
                <ul className="mt-2 grid gap-2 md:grid-cols-2">
                  {events.slice(0, 20).map((item) => (
                    <li key={item.id} className={`rounded-xl border p-3 ${item.readAt ? "border-border bg-surface" : "border-emerald-200 bg-emerald-50/60"}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-bold text-foreground">{item.title}</span>
                        <time className="font-mono text-[11px] text-muted" dateTime={item.sessionDateKey}>{item.sessionDateKey}</time>
                      </div>
                      <p className="mt-1 text-xs leading-5 text-muted">{item.detail}</p>
                      {item.symbols.length > 0 && (
                        <p className="mt-1 text-xs font-bold text-emerald-800">{item.symbols.join(", ")}</p>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-xs text-muted">No alert triggers yet. The first completed scan establishes a baseline for list and threshold changes.</p>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
