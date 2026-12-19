import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_USER_RESEARCH_ALERT_PREFERENCES,
  evaluateActiveUserResearchAlerts,
  evaluateAndSaveUserResearchAlerts,
  evaluateResearchAlerts,
  getUserResearchAlertHistory,
  researchAlertScanSkipReason,
  saveUserResearchAlertPreferences,
  validateUserResearchAlertPreferences,
} from "../src/lib/user-research-alerts.ts";

const row = (symbol, price, rs) => ({
  symbol,
  name: `${symbol} Ltd`,
  liquid: true,
  price,
  changePercent: 0,
  rs,
  vs50: 1,
  vs200: 1,
  fromHigh: 0,
  turnoverCr: 10,
  mcap: 1_000,
  stage: null,
  baseWk: null,
  baseDepth: null,
});

const scan = (rows, overrides = {}) => ({
  sessionDateKey: "2026-12-18",
  rows,
  closingPrices: Object.fromEntries(rows.map((item) => [item.symbol, item.price])),
  watchlistSymbols: ["AAA"],
  newHighSymbols: [],
  breakoutSymbols: [],
  top10Symbols: ["AAA", "OLD"],
  savedScans: [{
    name: "Leaders",
    filter: {
      search: "",
      sector: null,
      stage: null,
      minRs: 70,
      maxFromHigh: null,
      minTurnoverCr: null,
      minMcapCr: null,
      above50: false,
      above200: false,
      liquidOnly: true,
    },
  }],
  indeterminateSymbols: [],
  ...overrides,
});

function fakeDatabase() {
  const preferences = new Map();
  const states = new Map();
  const events = new Map();
  const savedScans = new Map();
  const watchlists = new Map();
  return {
    records: { preferences, states, events, savedScans, watchlists },
    async query(sql, values) {
      const [userId, second] = values ?? [];
      if (sql.startsWith("SELECT user_id, preferences")) {
        return { rows: [...preferences].map(([accountId, value]) => ({ user_id: accountId, preferences: value })) };
      }
      if (sql.startsWith("SELECT preferences")) {
        return { rows: preferences.has(userId) ? [{ preferences: preferences.get(userId) }] : [] };
      }
      if (sql.startsWith("SELECT scans")) {
        return { rows: savedScans.has(userId) ? [{ scans: savedScans.get(userId) }] : [] };
      }
      if (sql.startsWith("SELECT symbols")) {
        return { rows: watchlists.has(userId) ? [{ symbols: watchlists.get(userId) }] : [] };
      }
      if (sql.startsWith("SELECT session_date, state")) {
        const record = states.get(userId);
        return { rows: record ? [record] : [] };
      }
      if (sql.startsWith("INSERT INTO user_research_alert_preferences")) {
        preferences.set(userId, JSON.parse(second));
        return { rows: [] };
      }
      if (sql.startsWith("INSERT INTO user_research_alert_events")) {
        const [date, key, eventKind, eventPayload] = values.slice(1);
        const unique = `${userId}:${key}`;
        if (!events.has(unique)) {
          events.set(unique, {
            id: String(events.size + 1),
            user_id: userId,
            session_date: date,
            dedupe_key: key,
            kind: eventKind,
            payload: JSON.parse(eventPayload),
            read_at: null,
            created_at: new Date("2026-12-18T10:00:00.000Z"),
          });
        }
        return { rows: [] };
      }
      if (sql.startsWith("INSERT INTO user_research_alert_state")) {
        const [date, state] = values.slice(1);
        const current = states.get(userId);
        if (!current || current.session_date < date) {
          states.set(userId, { session_date: date, state: JSON.parse(state) });
        }
        return { rows: [] };
      }
      if (sql.includes("FROM user_research_alert_events")) {
        return {
          rows: [...events.values()].filter((item) => item.user_id === userId),
        };
      }
      if (sql.startsWith("SELECT session_date FROM user_research_alert_state")) {
        const state = states.get(userId);
        return { rows: state ? [{ session_date: state.session_date }] : [] };
      }
      throw new Error(`Unexpected alert query: ${sql}`);
    },
  };
}

test("preferences reject malformed thresholds and normalize valid symbols", () => {
  assert.equal(validateUserResearchAlertPreferences({}).ok, false);
  const result = validateUserResearchAlertPreferences({
    ...DEFAULT_USER_RESEARCH_ALERT_PREFERENCES,
    priceThresholds: [{ id: "threshold-1", symbol: "nse:reliance", direction: "above", price: 2500 }],
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.preferences.priceThresholds, [
    { id: "threshold-1", symbol: "RELIANCE", direction: "above", price: 2500 },
  ]);
});

test("completed-scan evaluation reports research changes and only threshold crossings", () => {
  const preferences = {
    ...DEFAULT_USER_RESEARCH_ALERT_PREFERENCES,
    watchlistNewHigh: true,
    watchlistBreakout: true,
    top10Changes: true,
    savedScreenNames: ["Leaders"],
    priceThresholds: [{ id: "above-100", symbol: "AAA", direction: "above", price: 100 }],
  };
  const baseline = evaluateResearchAlerts(preferences, {
    top10Symbols: null,
    screenMembership: {},
    thresholdAbove: {},
  }, scan([row("AAA", 95, 60)]));
  assert.deepEqual(baseline.events, []);

  const changed = evaluateResearchAlerts(preferences, baseline.state, scan(
    [row("AAA", 105, 80), row("BBB", 20, 85)],
    {
      newHighSymbols: ["AAA"],
      breakoutSymbols: ["AAA"],
      top10Symbols: ["AAA", "BBB"],
    },
  ));
  assert.deepEqual(changed.events.map((item) => item.kind).sort(), [
    "price_above",
    "saved_screen_entry",
    "top10_entry",
    "top10_exit",
    "watchlist_52w_high",
    "watchlist_breakout",
  ]);
  assert.deepEqual(changed.events.find((item) => item.kind === "saved_screen_entry").payload.symbols, ["AAA", "BBB"]);
  assert.deepEqual(changed.events.find((item) => item.kind === "top10_exit").payload.symbols, ["OLD"]);

  const leftScreen = evaluateResearchAlerts(preferences, changed.state, scan(
    [row("AAA", 105, 60), row("BBB", 20, 65)],
    { top10Symbols: ["AAA", "OLD"] },
  ));
  assert.deepEqual(leftScreen.events.find((item) => item.kind === "saved_screen_exit").payload.symbols, ["AAA", "BBB"]);
});

test("incomplete stock coverage preserves saved-screen members instead of reporting false exits", () => {
  const preferences = {
    ...DEFAULT_USER_RESEARCH_ALERT_PREFERENCES,
    savedScreenNames: ["Leaders"],
  };
  const baseline = evaluateResearchAlerts(preferences, {
    top10Symbols: ["AAA"],
    screenMembership: {},
    thresholdAbove: {},
  }, scan([row("AAA", 100, 85)]));
  const next = evaluateResearchAlerts(preferences, baseline.state, scan([], {
    top10Symbols: ["AAA"],
    indeterminateSymbols: ["AAA"],
  }));
  assert.deepEqual(next.events, []);
});

test("alert evaluation skips live, incomplete, mismatched and unavailable Top 10 scans", () => {
  const ready = {
    activeSessionDateKey: "2026-12-18",
    scanSessionDateKey: "2026-12-18",
    feedDay: "2026-12-18",
    scanCompletedAt: Date.parse("2026-12-18T15:40:00+05:30"),
    sessionCloseAt: Date.parse("2026-12-18T15:30:00+05:30"),
    marketOpen: false,
    comparable: true,
    record: true,
    reason: null,
    hasTop10: true,
  };
  assert.equal(researchAlertScanSkipReason(ready), null);
  assert.match(researchAlertScanSkipReason({ ...ready, marketOpen: true }), /market closes/);
  assert.match(researchAlertScanSkipReason({ ...ready, comparable: false, reason: "The latest scan refresh failed." }), /refresh failed/);
  assert.match(researchAlertScanSkipReason({ ...ready, feedDay: "2026-12-17" }), /do not match/);
  assert.match(researchAlertScanSkipReason({
    ...ready,
    scanCompletedAt: Date.parse("2026-12-18T15:29:00+05:30"),
  }), /refreshed after the market close/);
  assert.match(researchAlertScanSkipReason({ ...ready, hasTop10: false }), /Top 10 research list is unavailable/);
});

test("alert events and deduplication are isolated by account", async () => {
  const db = fakeDatabase();
  await saveUserResearchAlertPreferences("alice", {
    ...DEFAULT_USER_RESEARCH_ALERT_PREFERENCES,
    watchlistNewHigh: true,
  }, db);
  await saveUserResearchAlertPreferences("bob", DEFAULT_USER_RESEARCH_ALERT_PREFERENCES, db);

  const input = scan([row("AAA", 100, 80)], { newHighSymbols: ["AAA"] });
  await evaluateAndSaveUserResearchAlerts("alice", input, db);
  await evaluateAndSaveUserResearchAlerts("alice", input, db);
  await evaluateAndSaveUserResearchAlerts("bob", input, db);

  const alice = await getUserResearchAlertHistory("alice", db);
  const bob = await getUserResearchAlertHistory("bob", db);
  assert.equal(alice.events.length, 1);
  assert.equal(alice.events[0].kind, "watchlist_52w_high");
  assert.equal(alice.lastEvaluatedSessionDate, "2026-12-18");
  assert.deepEqual(bob.events, []);
  assert.equal(bob.lastEvaluatedSessionDate, "2026-12-18");
});

test("scheduled batch evaluation uses each account's watchlist and deduplicates retries", async () => {
  const db = fakeDatabase();
  await saveUserResearchAlertPreferences("alice", {
    ...DEFAULT_USER_RESEARCH_ALERT_PREFERENCES,
    watchlistNewHigh: true,
  }, db);
  await saveUserResearchAlertPreferences("bob", {
    ...DEFAULT_USER_RESEARCH_ALERT_PREFERENCES,
    watchlistNewHigh: true,
  }, db);
  db.records.watchlists.set("alice", ["AAA"]);
  db.records.watchlists.set("bob", ["BBB"]);

  const rows = [row("AAA", 100, 80), row("BBB", 100, 80)];
  const input = {
    sessionDateKey: "2026-12-18",
    rows,
    closingPrices: { AAA: 100, BBB: 100 },
    newHighSymbols: ["AAA"],
    breakoutSymbols: [],
    top10Symbols: [],
    indeterminateSymbols: [],
  };
  const first = await evaluateActiveUserResearchAlerts(input, db);
  const retry = await evaluateActiveUserResearchAlerts(input, db);

  assert.deepEqual(first, {
    sessionDateKey: "2026-12-18",
    configuredAccounts: 2,
    evaluatedAccounts: 2,
    failedAccounts: 0,
  });
  assert.deepEqual(retry, first);
  const alice = await getUserResearchAlertHistory("alice", db);
  const bob = await getUserResearchAlertHistory("bob", db);
  assert.deepEqual(alice.events.map((item) => item.kind), ["watchlist_52w_high"]);
  assert.deepEqual(bob.events, []);
});
