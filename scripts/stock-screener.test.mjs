import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SCREENER_FILTER, RELATIVE_LEADERS_PRESET, SCREENER_PRESETS, matchesScreener, sortScreenerRows, toScreenerCsv, toTradingViewList,
  parseSavedScans, upsertSavedScan, removeSavedScan, MAX_SAVED_SCANS, validateSavedScans,
} from "../src/lib/screen/stockScreener.ts";

const row = (over = {}) => ({
  symbol: "AAA", name: "Alpha Ltd", sector: "Healthcare", liquid: true, price: 100, changePercent: 1, rs: 80, vs50: 5, vs200: 12,
  fromHigh: 4, turnoverCr: 40, mcap: 5000, stage: "forming", baseWk: 8, baseDepth: 15, ...over,
});
const f = (over = {}) => ({ ...DEFAULT_SCREENER_FILTER, ...over });

test("the default filter hides thin stocks but nothing else", () => {
  assert.equal(matchesScreener(row(), f()), true);
  assert.equal(matchesScreener(row({ liquid: false }), f()), false);
  assert.equal(matchesScreener(row({ liquid: false }), f({ liquidOnly: false })), true);
});

test("search matches symbol or name, case-insensitively", () => {
  assert.equal(matchesScreener(row(), f({ search: "alph" })), true);
  assert.equal(matchesScreener(row(), f({ search: "aaa" })), true);
  assert.equal(matchesScreener(row(), f({ search: "zzz" })), false);
});

test("numeric floors and ceilings are inclusive, and a missing value fails a set bound", () => {
  assert.equal(matchesScreener(row({ rs: 80 }), f({ minRs: 80 })), true);
  assert.equal(matchesScreener(row({ rs: 79 }), f({ minRs: 80 })), false);
  assert.equal(matchesScreener(row({ rs: null }), f({ minRs: 1 })), false);
  assert.equal(matchesScreener(row({ rs: null }), f()), true); // no bound set, so a blank is fine
  assert.equal(matchesScreener(row({ fromHigh: 10 }), f({ maxFromHigh: 10 })), true);
  assert.equal(matchesScreener(row({ fromHigh: -10.5 }), f({ maxFromHigh: 10 })), false); // stored sign is ignored
  assert.equal(matchesScreener(row({ turnoverCr: 24 }), f({ minTurnoverCr: 25 })), false);
  assert.equal(matchesScreener(row({ mcap: 100 }), f({ minMcapCr: 500 })), false);
});

test("moving-average filters include equality and exclude below or unavailable trend data", () => {
  assert.equal(matchesScreener(row({ vs50: 0, vs200: 0 }), f({ above50: true, above200: true })), true);
  assert.equal(matchesScreener(row({ vs50: -0.1 }), f({ above50: true })), false);
  assert.equal(matchesScreener(row({ vs50: null }), f({ above50: true })), false);
  assert.equal(matchesScreener(row({ vs50: Number.NaN }), f({ above50: true })), false);
  assert.equal(matchesScreener(row({ vs200: -0.1 }), f({ above200: true })), false);
  assert.equal(matchesScreener(row({ vs200: null }), f({ above200: true })), false);
  assert.equal(matchesScreener(row({ vs200: Number.NaN }), f({ above200: true })), false);
});

test("the uptrend preset combines RS and both moving-average checks", () => {
  const preset = SCREENER_PRESETS.find((item) => item.label === "Above 50/200-DMA, RS 70+");
  assert.ok(preset);
  const filter = { ...DEFAULT_SCREENER_FILTER, ...preset.filter };
  assert.equal(matchesScreener(row({ rs: 70, vs50: 0, vs200: 0 }), filter), true);
  assert.equal(matchesScreener(row({ rs: 69 }), filter), false);
  assert.equal(matchesScreener(row({ vs200: -0.1 }), filter), false);
});

test("relative leaders use only the stated RS and 52-week-high filters", () => {
  const filter = { ...DEFAULT_SCREENER_FILTER, ...RELATIVE_LEADERS_PRESET.filter };
  assert.equal(matchesScreener(row({ rs: 80, fromHigh: 10 }), filter), true);
  assert.equal(matchesScreener(row({ rs: 79, fromHigh: 4 }), filter), false);
  assert.equal(matchesScreener(row({ rs: 90, fromHigh: 10.1 }), filter), false);
  assert.equal(matchesScreener(row({ rs: 90, fromHigh: 5, liquid: false }), filter), false);
  assert.deepEqual(RELATIVE_LEADERS_PRESET.filter, { minRs: 80, maxFromHigh: 10 });
});

test("sector and stage must match exactly", () => {
  assert.equal(matchesScreener(row(), f({ sector: "Healthcare", stage: "forming" })), true);
  assert.equal(matchesScreener(row(), f({ sector: "Energy" })), false);
  assert.equal(matchesScreener(row({ stage: null }), f({ stage: "forming" })), false);
});

test("sorting works across numbers and text, and blanks sink in both directions", () => {
  const rows = [row({ symbol: "B", rs: 50 }), row({ symbol: "A", rs: null }), row({ symbol: "C", rs: 90 })];
  assert.deepEqual(sortScreenerRows(rows, { key: "rs", dir: "desc" }).map((r) => r.symbol), ["C", "B", "A"]);
  assert.deepEqual(sortScreenerRows(rows, { key: "rs", dir: "asc" }).map((r) => r.symbol), ["B", "C", "A"]);
  assert.deepEqual(sortScreenerRows(rows, { key: "symbol", dir: "asc" }).map((r) => r.symbol), ["A", "B", "C"]);
  const trendRows = [row({ symbol: "B", vs200: 0 }), row({ symbol: "A", vs200: null }), row({ symbol: "C", vs200: -5 })];
  assert.deepEqual(sortScreenerRows(trendRows, { key: "vs200", dir: "asc" }).map((r) => r.symbol), ["C", "B", "A"]);
  assert.equal(rows[0].symbol, "B"); // input untouched
});

test("CSV has a header, quotes awkward text and neutralises spreadsheet formulas", () => {
  const csv = toScreenerCsv([row({ name: 'Smith, "Jones" & Co', symbol: "S&J" }), row({ name: "=SUM(A1)", rs: null })]).split("\n");
  assert.equal(csv[0].startsWith("Symbol,Name,Sector,Price"), true);
  assert.ok(csv[1].includes('"Smith, ""Jones"" & Co"'));
  assert.ok(csv[2].includes("'=SUM(A1)"));
  assert.equal(csv[2].split(",")[5], ""); // a blank RS stays blank, not "null"
});

test("TradingView list is comma-separated NSE symbols", () => {
  assert.equal(toTradingViewList([{ symbol: "TCS" }, { symbol: "M&M" }]), "NSE:TCS,NSE:M&M");
  assert.equal(toTradingViewList([]), "");
});

test("saved scans survive bad storage and keep only valid fields", () => {
  assert.deepEqual(parseSavedScans(null), []);
  assert.deepEqual(parseSavedScans("not json"), []);
  assert.deepEqual(parseSavedScans('{"a":1}'), []);
  const parsed = parseSavedScans(JSON.stringify([
    { name: " Leaders ", filter: { minRs: 80, stage: "forming", sector: 7, liquidOnly: false, search: 3 } },
    { name: "", filter: {} },
    { filter: {} },
    null,
  ]));
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].name, "Leaders");
  assert.equal(parsed[0].filter.minRs, 80);
  assert.equal(parsed[0].filter.stage, "forming");
  assert.equal(parsed[0].filter.sector, null); // wrong type dropped
  assert.equal(parsed[0].filter.search, "");
  assert.equal(parsed[0].filter.liquidOnly, false);
  assert.equal(parsed[0].filter.above50, false);
  assert.equal(parsed[0].filter.above200, false);
  const parsedTrend = parseSavedScans(JSON.stringify([{ name: "Trend", filter: { above50: true, above200: true } }]));
  assert.equal(parsedTrend[0].filter.above50, true);
  assert.equal(parsedTrend[0].filter.above200, true);
  assert.equal(parseSavedScans(JSON.stringify([{ name: "x", filter: { stage: "bogus" } }]))[0].filter.stage, null);
});

test("saving under an existing name replaces it, newest first, and the list is capped", () => {
  let list = [];
  list = upsertSavedScan(list, { name: "One", filter: f({ minRs: 1 }) });
  list = upsertSavedScan(list, { name: "Two", filter: f() });
  list = upsertSavedScan(list, { name: "one", filter: f({ minRs: 9 }) });
  assert.deepEqual(list.map((s) => s.name), ["one", "Two"]);
  assert.equal(list[0].filter.minRs, 9);
  assert.deepEqual(upsertSavedScan(list, { name: "   ", filter: f() }).map((s) => s.name), ["one", "Two"]);
  for (let i = 0; i < 30; i++) list = upsertSavedScan(list, { name: `s${i}`, filter: f() });
  assert.equal(list.length, MAX_SAVED_SCANS);
  assert.deepEqual(removeSavedScan(list, "s29").some((s) => s.name === "s29"), false);
});

test("saved scans validate persisted filter bounds and normalize optional fields", () => {
  const valid = validateSavedScans([{ name: "  Leaders  ", filter: { search: "  TCS ", minRs: 80, stage: "forming" } }]);
  assert.deepEqual(valid, {
    ok: true,
    scans: [{ name: "Leaders", filter: { search: "TCS", sector: null, stage: "forming", minRs: 80, maxFromHigh: null, minTurnoverCr: null, minMcapCr: null, above50: false, above200: false, liquidOnly: true, minTilt: null, maxNegatives: null } }],
  });
  assert.equal(validateSavedScans([{ name: "Trend", filter: { above50: true, above200: true } }]).ok, true);
  assert.equal(validateSavedScans([{ name: "bad", filter: { minRs: 100 } }]).ok, false);
  assert.equal(validateSavedScans([{ name: "bad", filter: { above50: "true" } }]).ok, false);
  assert.equal(validateSavedScans([{ name: "bad", filter: { stage: "unknown" } }]).ok, false);
  assert.equal(validateSavedScans([{ name: "same", filter: {} }, { name: "SAME", filter: {} }]).ok, false);
  assert.equal(validateSavedScans(Array.from({ length: MAX_SAVED_SCANS + 1 }, (_, i) => ({ name: `scan-${i}`, filter: {} }))).ok, false);
  const tilted = validateSavedScans([{ name: "Tilt", filter: { minTilt: 70, maxNegatives: 2 } }]);
  assert.equal(tilted.ok, true);
  assert.equal(tilted.scans[0].filter.minTilt, 70);
  assert.equal(tilted.scans[0].filter.maxNegatives, 2);
  assert.equal(validateSavedScans([{ name: "bad", filter: { minTilt: 101 } }]).ok, false);
  assert.equal(validateSavedScans([{ name: "bad", filter: { maxNegatives: -1 } }]).ok, false);
});

// ---- positives / negatives bar ----
const withPn = (symbol, pn) => row({ symbol, pn });

test("sorting by tilt puts the highest first, and rows with no counts sink whichever way it is sorted", () => {
  const rows = [withPn("MID", { p: 8, n: 4, tilt: 30 }), withPn("NONE", undefined), withPn("HIGH", { p: 13, n: 1, tilt: 86 }), withPn("LOW", { p: 2, n: 9, tilt: -64 }), withPn("NULL", null)];
  assert.deepEqual(sortScreenerRows(rows, { key: "tilt", dir: "desc" }).map((r) => r.symbol).slice(0, 3), ["HIGH", "MID", "LOW"]);
  assert.deepEqual(sortScreenerRows(rows, { key: "tilt", dir: "asc" }).map((r) => r.symbol).slice(0, 3), ["LOW", "MID", "HIGH"]);
  for (const dir of ["asc", "desc"]) assert.deepEqual(sortScreenerRows(rows, { key: "tilt", dir }).map((r) => r.symbol).slice(3).sort(), ["NONE", "NULL"]);
});

test("tilt and negatives filters are inclusive, and a row with no counts fails a set bound but passes when none is set", () => {
  const strong = withPn("S", { p: 13, n: 1, tilt: 86 }), edge = withPn("E", { p: 5, n: 3, tilt: 35 }), weak = withPn("W", { p: 2, n: 9, tilt: -64 });
  assert.equal(matchesScreener(edge, f({ minTilt: 35 })), true);
  assert.equal(matchesScreener(withPn("E2", { p: 5, n: 3, tilt: 34 }), f({ minTilt: 35 })), false);
  assert.equal(matchesScreener(weak, f({ minTilt: 0 })), false);
  assert.equal(matchesScreener(strong, f({ minTilt: 35, maxNegatives: 1 })), true);
  assert.equal(matchesScreener(edge, f({ maxNegatives: 2 })), false);
  assert.equal(matchesScreener(edge, f({ maxNegatives: 3 })), true);
  assert.equal(matchesScreener(withPn("N", null), f({ minTilt: -100 })), false);
  assert.equal(matchesScreener(withPn("N", undefined), f({ maxNegatives: 99 })), false);
  assert.equal(matchesScreener(withPn("N", null), f()), true);
  assert.equal(DEFAULT_SCREENER_FILTER.minTilt, null);
  assert.equal(DEFAULT_SCREENER_FILTER.maxNegatives, null);
  const preset = SCREENER_PRESETS.find((item) => item.label === "Strongly positive chart (tilt 70+)");
  assert.ok(preset);
  assert.equal(matchesScreener(withPn("P", { p: 13, n: 0, tilt: 100 }), { ...DEFAULT_SCREENER_FILTER, ...preset.filter }), true);
  assert.equal(matchesScreener(withPn("Q", { p: 5, n: 3, tilt: 35 }), { ...DEFAULT_SCREENER_FILTER, ...preset.filter }), false);
});

test("scans saved before these filters existed still load, and mean no limit", () => {
  const old = JSON.stringify([{ name: "Old", filter: { search: "", sector: null, stage: null, minRs: 70, maxFromHigh: null, minTurnoverCr: null, minMcapCr: null, liquidOnly: true } }]);
  const [scan] = parseSavedScans(old);
  assert.equal(scan.filter.minRs, 70);
  assert.equal(scan.filter.minTilt, null);
  assert.equal(scan.filter.maxNegatives, null);
  const kept = parseSavedScans(JSON.stringify([{ name: "New", filter: { ...f({ minTilt: 35, maxNegatives: 2 }) } }]));
  assert.equal(kept[0].filter.minTilt, 35);
  assert.equal(kept[0].filter.maxNegatives, 2);
  assert.equal(parseSavedScans(JSON.stringify([{ name: "Bad", filter: { minTilt: "high" } }]))[0].filter.minTilt, null);
});

test("the CSV carries positives, negatives and tilt, empty when a row has none", () => {
  const csv = toScreenerCsv([withPn("A", { p: 13, n: 1, tilt: 86 }), withPn("B", null)]).split("\n");
  assert.match(csv[0], /,Positives,Negatives,Tilt$/);
  assert.match(csv[1], /,13,1,86$/);
  assert.match(csv[2], /,,,$/);
});

test("stocks tied on tilt are ordered by how many positives they have", () => {
  const rows = [withPn("FEW", { p: 9, n: 0, tilt: 100 }), withPn("MANY", { p: 18, n: 0, tilt: 100 }), withPn("SOME", { p: 14, n: 0, tilt: 100 })];
  assert.deepEqual(sortScreenerRows(rows, { key: "tilt", dir: "desc" }).map((r) => r.symbol), ["MANY", "SOME", "FEW"]);
  assert.deepEqual(sortScreenerRows(rows, { key: "tilt", dir: "asc" }).map((r) => r.symbol), ["FEW", "SOME", "MANY"]);
});
