import { createHash } from "node:crypto";
import type { Pool } from "pg";
import { matchesScreener, type SavedScan, type ScreenerRow } from "./screen/stockScreener.ts";
import { DEFAULT_WATCHLIST, NIFTY50_SYMBOLS } from "./market/defaults.ts";
import { normalizeWatchlistSymbol, normalizeWatchlistSymbols } from "./market/watchlistSymbols.ts";
import { getUserSavedScans } from "./user-saved-scans.ts";

type ResearchAlertDatabase = Pick<Pool, "query">;

export interface PriceThresholdAlert {
  id: string;
  symbol: string;
  direction: "above" | "below";
  price: number;
}

export interface UserResearchAlertPreferences {
  watchlistNewHigh: boolean;
  watchlistBreakout: boolean;
  top10Changes: boolean;
  savedScreenNames: string[];
  priceThresholds: PriceThresholdAlert[];
}

export const DEFAULT_USER_RESEARCH_ALERT_PREFERENCES: UserResearchAlertPreferences = {
  watchlistNewHigh: false,
  watchlistBreakout: false,
  top10Changes: false,
  savedScreenNames: [],
  priceThresholds: [],
};

export interface UserResearchAlertEvent {
  id: string;
  sessionDateKey: string;
  kind: string;
  title: string;
  detail: string;
  symbols: string[];
  readAt: string | null;
  createdAt: string;
}

export interface ResearchAlertEvaluationState {
  top10Symbols: string[] | null;
  screenMembership: Record<string, string[]>;
  thresholdAbove: Record<string, boolean>;
}

export interface ResearchAlertScanInput {
  sessionDateKey: string;
  rows: ScreenerRow[];
  closingPrices: Readonly<Record<string, number>>;
  watchlistSymbols: string[];
  newHighSymbols: string[];
  breakoutSymbols: string[];
  top10Symbols: string[] | null;
  savedScans: SavedScan[];
  indeterminateSymbols: string[];
}

export interface ResearchAlertEvaluationStatus {
  sessionDateKey: string;
  evaluated: boolean;
  skippedReason: string | null;
  error?: string;
}

export interface ResearchAlertBatchEvaluationStatus {
  sessionDateKey: string;
  configuredAccounts: number;
  evaluatedAccounts: number;
  failedAccounts: number;
}

export interface ScheduledResearchAlertEvaluationStatus extends ResearchAlertBatchEvaluationStatus {
  skippedReason: string | null;
  retryable: boolean;
}

const EMPTY_STATE: ResearchAlertEvaluationState = {
  top10Symbols: null,
  screenMembership: {},
  thresholdAbove: {},
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function validDateKey(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

function parseStringList(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
    throw new Error(`Stored research alert ${label} is invalid.`);
  }
  return [...new Set(value)];
}

function parseEvaluationState(value: unknown): ResearchAlertEvaluationState {
  let state = value;
  if (typeof state === "string") {
    try {
      state = JSON.parse(state) as unknown;
    } catch {
      throw new Error("Stored research alert evaluation state is not valid JSON.");
    }
  }
  if (!isRecord(state) || !isRecord(state.screenMembership) || !isRecord(state.thresholdAbove)) {
    throw new Error("Stored research alert evaluation state is malformed.");
  }
  const screenMembership: Record<string, string[]> = {};
  for (const [key, symbols] of Object.entries(state.screenMembership)) {
    screenMembership[key] = parseStringList(symbols, "screen membership");
  }
  const thresholdAbove: Record<string, boolean> = {};
  for (const [key, above] of Object.entries(state.thresholdAbove)) {
    if (typeof above !== "boolean") throw new Error("Stored research alert threshold state is invalid.");
    thresholdAbove[key] = above;
  }
  const top10Symbols = state.top10Symbols === null
    ? null
    : parseStringList(state.top10Symbols, "Top 10 membership");
  return { top10Symbols, screenMembership, thresholdAbove };
}

export function validateUserResearchAlertPreferences(value: unknown):
  | { ok: true; preferences: UserResearchAlertPreferences }
  | { ok: false; error: string } {
  if (!isRecord(value)) return { ok: false, error: "Alert preferences must be an object." };

  const watchlistNewHigh = value.watchlistNewHigh;
  const watchlistBreakout = value.watchlistBreakout;
  const top10Changes = value.top10Changes;
  if (typeof watchlistNewHigh !== "boolean") return { ok: false, error: "watchlistNewHigh must be a boolean." };
  if (typeof watchlistBreakout !== "boolean") return { ok: false, error: "watchlistBreakout must be a boolean." };
  if (typeof top10Changes !== "boolean") return { ok: false, error: "top10Changes must be a boolean." };
  if (!Array.isArray(value.savedScreenNames) || value.savedScreenNames.length > 20) {
    return { ok: false, error: "Choose at most 20 saved screens for alerts." };
  }
  const savedScreenNames: string[] = [];
  const seenScreens = new Set<string>();
  for (const item of value.savedScreenNames) {
    if (typeof item !== "string" || !item.trim() || item.trim().length > 60) {
      return { ok: false, error: "Each saved-screen alert needs a valid screen name." };
    }
    const name = item.trim();
    const key = name.toLowerCase();
    if (seenScreens.has(key)) return { ok: false, error: "Saved-screen alert names must be unique." };
    seenScreens.add(key);
    savedScreenNames.push(name);
  }

  if (!Array.isArray(value.priceThresholds) || value.priceThresholds.length > 20) {
    return { ok: false, error: "Create at most 20 closing-price alerts." };
  }
  const priceThresholds: PriceThresholdAlert[] = [];
  const seenIds = new Set<string>();
  for (const item of value.priceThresholds) {
    if (!isRecord(item)
      || typeof item.id !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(item.id)
      || typeof item.symbol !== "string"
      || (item.direction !== "above" && item.direction !== "below")
      || typeof item.price !== "number" || !Number.isFinite(item.price)
      || item.price < 0.01 || item.price > 1_000_000_000) {
      return { ok: false, error: "A closing-price alert is invalid." };
    }
    if (seenIds.has(item.id)) return { ok: false, error: "Closing-price alert ids must be unique." };
    seenIds.add(item.id);
    const symbol = normalizeWatchlistSymbol(item.symbol);
    if (!/^[A-Z0-9][A-Z0-9.&_-]{0,19}$/.test(symbol)) {
      return { ok: false, error: `Invalid closing-price alert symbol: ${item.symbol}` };
    }
    priceThresholds.push({ id: item.id, symbol, direction: item.direction, price: item.price });
  }

  return {
    ok: true,
    preferences: {
      watchlistNewHigh,
      watchlistBreakout,
      top10Changes,
      savedScreenNames,
      priceThresholds,
    },
  };
}

export async function getUserResearchAlertPreferences(
  userId: string,
  db: ResearchAlertDatabase,
): Promise<UserResearchAlertPreferences> {
  const result = await db.query<{ preferences: unknown }>(
    "SELECT preferences FROM user_research_alert_preferences WHERE user_id = $1",
    [userId],
  );
  const stored = result.rows[0]?.preferences;
  if (stored === undefined) return DEFAULT_USER_RESEARCH_ALERT_PREFERENCES;
  const validated = validateUserResearchAlertPreferences(stored);
  if (!validated.ok) throw new Error(`Stored research alert preferences are invalid: ${validated.error}`);
  return validated.preferences;
}

export async function saveUserResearchAlertPreferences(
  userId: string,
  preferences: UserResearchAlertPreferences,
  db: ResearchAlertDatabase,
): Promise<void> {
  await db.query(
    `INSERT INTO user_research_alert_preferences (user_id, preferences, updated_at)
     VALUES ($1, $2::jsonb, now())
     ON CONFLICT (user_id) DO UPDATE SET preferences = EXCLUDED.preferences, updated_at = now()`,
    [userId, JSON.stringify(preferences)],
  );
}

function event(
  sessionDateKey: string,
  kind: string,
  ruleKey: string,
  title: string,
  symbols: string[],
  detail: string,
) {
  return {
    dedupeKey: `${sessionDateKey}:${ruleKey}:${kind}`,
    kind,
    payload: { title, detail, symbols },
  };
}

function screenStateKey(scan: SavedScan): string {
  return createHash("sha256")
    .update(JSON.stringify({ name: scan.name.toLowerCase(), filter: scan.filter }))
    .digest("hex");
}

function isEnabled(preferences: UserResearchAlertPreferences): boolean {
  return preferences.watchlistNewHigh
    || preferences.watchlistBreakout
    || preferences.top10Changes
    || preferences.savedScreenNames.length > 0
    || preferences.priceThresholds.length > 0;
}

export function researchAlertScanSkipReason(input: {
  activeSessionDateKey: string;
  scanSessionDateKey: string;
  feedDay: string | null;
  scanCompletedAt: number;
  sessionCloseAt: number;
  marketOpen: boolean;
  comparable: boolean;
  record: boolean;
  reason: string | null;
  hasTop10: boolean;
}): string | null {
  if (input.marketOpen) return "Alerts are checked only after the market closes.";
  if (!input.comparable) return input.reason ?? "The scan is incomplete or stale.";
  if (!input.record) return input.reason ?? "Alerts require a complete, closed scan.";
  if (input.scanSessionDateKey !== input.activeSessionDateKey || input.feedDay !== input.activeSessionDateKey) {
    return "The latest daily bars do not match the completed session.";
  }
  if (!Number.isFinite(input.scanCompletedAt) || input.scanCompletedAt < input.sessionCloseAt) {
    return "Waiting for a scan refreshed after the market close.";
  }
  if (!input.hasTop10) return "The completed Top 10 research list is unavailable.";
  return null;
}

export function evaluateResearchAlerts(
  preferences: UserResearchAlertPreferences,
  previous: ResearchAlertEvaluationState,
  input: ResearchAlertScanInput,
): { state: ResearchAlertEvaluationState; events: ReturnType<typeof event>[] } {
  if (!validDateKey(input.sessionDateKey)) throw new Error("Research alerts require a valid session date.");
  if (!isEnabled(preferences)) return { state: previous, events: [] };

  const events: ReturnType<typeof event>[] = [];
  const watchlist = new Set(input.watchlistSymbols);
  const indeterminate = new Set(input.indeterminateSymbols);

  if (preferences.watchlistNewHigh) {
    const symbols = [...new Set(input.newHighSymbols.filter((symbol) => watchlist.has(symbol)))].sort();
    if (symbols.length) {
      events.push(event(input.sessionDateKey, "watchlist_52w_high", "watchlist-high", "New 52-week closing high", symbols,
        `${symbols.length} watchlist stock${symbols.length === 1 ? "" : "s"} closed above the previous 251-session closing high.`));
    }
  }

  if (preferences.watchlistBreakout) {
    const symbols = [...new Set(input.breakoutSymbols.filter((symbol) => watchlist.has(symbol)))].sort();
    if (symbols.length) {
      events.push(event(input.sessionDateKey, "watchlist_breakout", "watchlist-breakout", "Confirmed breakout", symbols,
        `${symbols.length} watchlist stock${symbols.length === 1 ? "" : "s"} registered a confirmed close breakout in the completed scan.`));
    }
  }

  let top10Symbols = previous.top10Symbols;
  if (input.top10Symbols !== null) {
    const currentTop10 = [...new Set(input.top10Symbols)].sort();
    if (preferences.top10Changes && previous.top10Symbols !== null) {
      const oldSet = new Set(previous.top10Symbols);
      const currentSet = new Set(currentTop10);
      const entered = currentTop10.filter((symbol) => !oldSet.has(symbol));
      const left = previous.top10Symbols.filter((symbol) => !currentSet.has(symbol));
      if (entered.length) {
        events.push(event(input.sessionDateKey, "top10_entry", "top10", "New in Top 10 research list", entered,
          `${entered.length} stock${entered.length === 1 ? "" : "s"} entered the Top 10 technical-checklist list.`));
      }
      if (left.length) {
        events.push(event(input.sessionDateKey, "top10_exit", "top10", "Left Top 10 research list", left,
          `${left.length} stock${left.length === 1 ? "" : "s"} left the Top 10 technical-checklist list.`));
      }
    }
    top10Symbols = currentTop10;
  }

  const screenMembership: Record<string, string[]> = { ...previous.screenMembership };
  const selectedScreens = new Set(preferences.savedScreenNames.map((name) => name.toLowerCase()));
  for (const scan of input.savedScans) {
    if (!selectedScreens.has(scan.name.toLowerCase())) continue;
    const key = screenStateKey(scan);
    const previousMembers = previous.screenMembership[key];
    const currentMembers = new Set(
      input.rows.filter((row) => matchesScreener(row, scan.filter)).map((row) => row.symbol),
    );
    if (previousMembers) {
      for (const symbol of previousMembers) {
        if (indeterminate.has(symbol)) currentMembers.add(symbol);
      }
    }
    const members = [...currentMembers].sort();
    if (previousMembers) {
      const previousSet = new Set(previousMembers);
      const currentSet = new Set(members);
      const entered = members.filter((symbol) => !previousSet.has(symbol));
      const left = previousMembers.filter((symbol) => !currentSet.has(symbol));
      const ruleKey = `screen-${key}`;
      if (entered.length) {
        events.push(event(input.sessionDateKey, "saved_screen_entry", ruleKey, `${scan.name}: new matches`, entered,
          `${entered.length} stock${entered.length === 1 ? "" : "s"} entered this saved screen.`));
      }
      if (left.length) {
        events.push(event(input.sessionDateKey, "saved_screen_exit", ruleKey, `${scan.name}: no longer matches`, left,
          `${left.length} stock${left.length === 1 ? "" : "s"} left this saved screen.`));
      }
    }
    screenMembership[key] = members;
  }

  const thresholdAbove = { ...previous.thresholdAbove };
  for (const threshold of preferences.priceThresholds) {
    const price = input.closingPrices[threshold.symbol];
    if (!Number.isFinite(price)) continue;
    const conditionKey = `${threshold.id}:${threshold.direction}:${threshold.price}`;
    const above = threshold.direction === "above" ? price >= threshold.price : price <= threshold.price;
    const previousCondition = previous.thresholdAbove[conditionKey];
    if (previousCondition !== undefined && previousCondition !== above) {
      const kind = above ? "price_above" : "price_below";
      const detail = above
        ? `${threshold.symbol} closed at ₹${price.toFixed(2)}, at or above ₹${threshold.price.toFixed(2)}.`
        : `${threshold.symbol} closed at ₹${price.toFixed(2)}, at or below ₹${threshold.price.toFixed(2)}.`;
      events.push(event(input.sessionDateKey, kind, `threshold-${conditionKey}`, `${threshold.symbol} crossed ${above ? "above" : "below"} ₹${threshold.price}`, [threshold.symbol], detail));
    }
    thresholdAbove[conditionKey] = above;
  }

  return { state: { top10Symbols, screenMembership, thresholdAbove }, events };
}

export async function evaluateAndSaveUserResearchAlerts(
  userId: string,
  input: ResearchAlertScanInput,
  db: ResearchAlertDatabase,
  preferenceOverride?: UserResearchAlertPreferences,
): Promise<ResearchAlertEvaluationStatus> {
  const preferences = preferenceOverride ?? await getUserResearchAlertPreferences(userId, db);
  const previousResult = await db.query<{ session_date: string | Date | null; state: unknown }>(
    "SELECT session_date, state FROM user_research_alert_state WHERE user_id = $1",
    [userId],
  );
  const previousDate = previousResult.rows[0]?.session_date;
  const previousDateKey = previousDate instanceof Date ? previousDate.toISOString().slice(0, 10) : previousDate ?? null;
  if (previousDateKey && previousDateKey >= input.sessionDateKey) {
    return { sessionDateKey: input.sessionDateKey, evaluated: true, skippedReason: null };
  }

  const previousState = previousResult.rows[0]?.state === undefined
    ? EMPTY_STATE
    : parseEvaluationState(previousResult.rows[0].state);
  const result = evaluateResearchAlerts(preferences, previousState, input);

  for (const item of result.events) {
    await db.query(
      `INSERT INTO user_research_alert_events (user_id, session_date, dedupe_key, kind, payload)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       ON CONFLICT (user_id, dedupe_key) DO NOTHING`,
      [userId, input.sessionDateKey, item.dedupeKey, item.kind, JSON.stringify(item.payload)],
    );
  }
  await db.query(
    `INSERT INTO user_research_alert_state (user_id, session_date, state, updated_at)
     VALUES ($1, $2, $3::jsonb, now())
     ON CONFLICT (user_id) DO UPDATE SET
       session_date = EXCLUDED.session_date,
       state = EXCLUDED.state,
       updated_at = now()
     WHERE user_research_alert_state.session_date < EXCLUDED.session_date`,
    [userId, input.sessionDateKey, JSON.stringify(result.state)],
  );

  return { sessionDateKey: input.sessionDateKey, evaluated: true, skippedReason: null };
}

export async function evaluateActiveUserResearchAlerts(
  input: Omit<ResearchAlertScanInput, "watchlistSymbols" | "savedScans">,
  db: ResearchAlertDatabase,
): Promise<ResearchAlertBatchEvaluationStatus> {
  const accounts = await db.query<{ user_id: string; preferences: unknown }>(
    "SELECT user_id, preferences FROM user_research_alert_preferences",
  );
  let configuredAccounts = 0;
  let evaluatedAccounts = 0;
  let failedAccounts = 0;

  for (const account of accounts.rows) {
    try {
      const validated = validateUserResearchAlertPreferences(account.preferences);
      if (!validated.ok) throw new Error(`Stored research alert preferences are invalid: ${validated.error}`);
      if (!isEnabled(validated.preferences)) continue;
      configuredAccounts += 1;

      const [savedScans, watchlistResult] = await Promise.all([
        getUserSavedScans(account.user_id, db),
        db.query<{ symbols: unknown }>(
          "SELECT symbols FROM user_watchlists WHERE user_id = $1",
          [account.user_id],
        ),
      ]);
      const storedSymbols = watchlistResult.rows[0]?.symbols;
      const personalSymbols = storedSymbols === undefined
        ? DEFAULT_WATCHLIST
        : normalizeWatchlistSymbols(storedSymbols);
      const watchlistSymbols = [...new Set([...NIFTY50_SYMBOLS, ...personalSymbols])];
      await evaluateAndSaveUserResearchAlerts(account.user_id, {
        ...input,
        watchlistSymbols,
        savedScans: savedScans.scans,
      }, db, validated.preferences);
      evaluatedAccounts += 1;
    } catch (error) {
      failedAccounts += 1;
      console.error(`[research-alerts] scheduled evaluation failed for account ${account.user_id}:`, error);
    }
  }

  return {
    sessionDateKey: input.sessionDateKey,
    configuredAccounts,
    evaluatedAccounts,
    failedAccounts,
  };
}

function parseEventPayload(value: unknown): { title: string; detail: string; symbols: string[] } {
  let payload = value;
  if (typeof payload === "string") {
    try {
      payload = JSON.parse(payload) as unknown;
    } catch {
      throw new Error("Stored research alert event is not valid JSON.");
    }
  }
  if (!isRecord(payload) || typeof payload.title !== "string" || typeof payload.detail !== "string") {
    throw new Error("Stored research alert event is malformed.");
  }
  return { title: payload.title, detail: payload.detail, symbols: parseStringList(payload.symbols, "event symbols") };
}

export async function getUserResearchAlertHistory(
  userId: string,
  db: ResearchAlertDatabase,
): Promise<{ events: UserResearchAlertEvent[]; lastEvaluatedSessionDate: string | null }> {
  const [eventResult, stateResult] = await Promise.all([
    db.query<{
      id: string | number;
      session_date: string | Date;
      kind: string;
      payload: unknown;
      read_at: string | Date | null;
      created_at: string | Date;
    }>(
      `SELECT id, session_date, kind, payload, read_at, created_at
       FROM user_research_alert_events
       WHERE user_id = $1
       ORDER BY session_date DESC, id DESC
       LIMIT 100`,
      [userId],
    ),
    db.query<{ session_date: string | Date }>(
      "SELECT session_date FROM user_research_alert_state WHERE user_id = $1",
      [userId],
    ),
  ]);
  const events = eventResult.rows.map((row) => ({
    id: String(row.id),
    sessionDateKey: row.session_date instanceof Date ? row.session_date.toISOString().slice(0, 10) : row.session_date,
    kind: row.kind,
    ...parseEventPayload(row.payload),
    readAt: row.read_at == null ? null : new Date(row.read_at).toISOString(),
    createdAt: new Date(row.created_at).toISOString(),
  }));
  const lastDate = stateResult.rows[0]?.session_date;
  return {
    events,
    lastEvaluatedSessionDate: lastDate instanceof Date ? lastDate.toISOString().slice(0, 10) : lastDate ?? null,
  };
}

export async function markUserResearchAlertHistoryRead(
  userId: string,
  db: ResearchAlertDatabase,
): Promise<void> {
  await db.query(
    "UPDATE user_research_alert_events SET read_at = now() WHERE user_id = $1 AND read_at IS NULL",
    [userId],
  );
}
