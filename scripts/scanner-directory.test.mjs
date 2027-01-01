import test from "node:test";
import assert from "node:assert/strict";
import { SCANNER_DIRECTORY, TRADING_STYLES, directoryCounts, directoryDataAsOf, directoryPreviewSymbols, scannerEvidence } from "../src/lib/screen/scannerDirectory.ts";
import { VISIBLE_SCANNER_KEYS } from "../src/lib/screen/chartinkScans.ts";
import { RSI_EDGE_SCAN_KEYS } from "../src/lib/screen/rsiEdgeSource.ts";

const row = (symbol, overrides = {}) => ({ key: symbol, symbol, screens: [], stage: null, rpciApprox: null, oscillatorScore: null, ...overrides });

test("directory lists exactly the visible scanners, each with a rule and style", () => {
  const triggers = SCANNER_DIRECTORY.filter((entry) => entry.source.kind === "trigger").map((entry) => entry.source.key);
  assert.deepEqual(triggers, VISIBLE_SCANNER_KEYS);
  const edges = SCANNER_DIRECTORY.filter((entry) => entry.source.kind === "rsi-edge").map((entry) => entry.source.key);
  assert.deepEqual(edges, RSI_EDGE_SCAN_KEYS);
  assert.equal(new Set(SCANNER_DIRECTORY.map((entry) => entry.id)).size, SCANNER_DIRECTORY.length);
  for (const entry of SCANNER_DIRECTORY) {
    assert.ok(entry.rule.length > 20, entry.id);
    assert.ok(TRADING_STYLES[entry.horizon], entry.id);
  }
});

test("every visible scanner has an explicit evidence grade and a relevant caveat", () => {
  for (const entry of SCANNER_DIRECTORY) {
    const evidence = scannerEvidence(entry);
    assert.ok(evidence.label.length > 5, entry.id);
    assert.ok(evidence.detail.length > 40, entry.id);
    if (entry.source.kind === "screen" || entry.source.kind === "trigger") {
      assert.equal(evidence.level, "historical", entry.id);
    } else if (entry.source.kind === "bottomed") {
      assert.equal(evidence.level, "limited", entry.id);
    } else {
      assert.equal(evidence.level, "unvalidated", entry.id);
    }
  }
});

test("counts are null until each source loads", () => {
  const counts = directoryCounts(null, null, null);
  for (const entry of SCANNER_DIRECTORY) assert.equal(counts.get(entry.id).count, null, entry.id);
});

test("Core Setups count unique active symbols across primary and extra rows, excluding played-out", () => {
  const scan = {
    rows: [row("AAA", { screens: ["VCP"], stage: "breakout" }), row("BBB", { screens: ["VCP"], stage: "played-out" })],
    extraRows: [row("AAA", { screens: ["VCP"], stage: "breakout" }), row("CCC", { screens: ["VCP", "Blue sky"], stage: "forming" })],
  };
  const counts = directoryCounts(scan, null, null);
  assert.deepEqual(counts.get("screen-vcp"), { count: 2, detail: "1 fresh breakout" });
  assert.equal(counts.get("screen-blue-sky").count, 1);
  assert.equal(counts.get("screen-ipo").count, 0);
});

test("card previews use active screen matches, deduplicate symbols, and cap at three", () => {
  const scan = {
    rows: [
      row("AAA", { screens: ["VCP"], stage: "breakout" }),
      row("BBB", { screens: ["VCP"], stage: "forming" }),
      row("CCC", { screens: ["VCP"], stage: "climbing" }),
      row("DDD", { screens: ["VCP"], stage: "forming" }),
      row("OLD", { screens: ["VCP"], stage: "played-out" }),
    ],
    extraRows: [row("AAA", { screens: ["VCP"], stage: "breakout" })],
  };
  const entry = SCANNER_DIRECTORY.find((item) => item.id === "screen-vcp");
  assert.ok(entry);
  assert.deepEqual(directoryPreviewSymbols(entry, scan, null, null), ["AAA", "BBB", "CCC"]);
});

test("directory dates come from each scanner's own source and use IST", () => {
  const screen = SCANNER_DIRECTORY.find((entry) => entry.id === "screen-vcp");
  const trigger = SCANNER_DIRECTORY.find((entry) => entry.id === "trigger-range");
  const edge = SCANNER_DIRECTORY.find((entry) => entry.id === "rsi-edge-daily-bullish");
  const monthly = SCANNER_DIRECTORY.find((entry) => entry.id === "monthly-setups");
  assert.ok(screen && trigger && edge && monthly);
  assert.equal(directoryDataAsOf(screen, { sessionDateKey: "2026-12-18" }, null, null), "18 Dec 2026");
  assert.equal(directoryDataAsOf(trigger, null, { sessionDateKey: "2026-12-17" }, null), "17 Dec 2026");
  assert.equal(directoryDataAsOf(edge, null, null, {
    updatedAt: Date.parse("2026-12-18T19:00:00.000Z"),
    scanners: { "daily-bullish": { rows: [] } },
    errors: {},
  }), "19 Dec 2026");
  assert.equal(directoryDataAsOf(edge, null, null, {
    updatedAt: Date.now(),
    scanners: {},
    errors: { "daily-bullish": "unavailable" },
  }), null);
  assert.equal(directoryDataAsOf(monthly, { sessionDateKey: "2026-12-18" }, null, null), null);
});

test("RPCI and oscillator counts", () => {
  const scan = {
    rows: [
      row("AAA", { rpciApprox: { stage: "breakout" }, oscillatorScore: { score: 12, freshJump: true } }),
      row("BBB", { rpciApprox: { stage: "forming" }, oscillatorScore: { score: 10.9, freshJump: false } }),
    ],
  };
  const counts = directoryCounts(scan, null, null);
  assert.deepEqual(counts.get("rpci"), { count: 2, detail: "1 confirmed breakout" });
  assert.equal(counts.get("oscillator-strong").count, 1);
  assert.equal(counts.get("oscillator-fresh").count, 1);
});

test("Trade Triggers count liquid hits only; RSI Edge failures stay unavailable", () => {
  const scanners = { results: { range: [{ symbol: "AAA", passesFloor: true }, { symbol: "BBB", passesFloor: false }], nr7: [], fall4: [], rsidiv: [] } };
  const rsiEdge = {
    scanners: { "daily-bullish": { rows: [{ symbol: "AAA" }, { symbol: "AAA" }, { symbol: "BBB" }] }, bearish: { rows: [{ symbol: "ZZZ" }] } },
    errors: { bearish: "timeout" },
  };
  const counts = directoryCounts(null, scanners, rsiEdge);
  assert.deepEqual(counts.get("trigger-range"), { count: 1, detail: "+1 below liquidity floor" });
  assert.equal(counts.get("trigger-nr7").count, 0);
  assert.equal(counts.get("rsi-edge-daily-bullish").count, 2);
  assert.equal(counts.get("rsi-edge-weekly-bullish").count, null);
  assert.deepEqual(counts.get("rsi-edge-bearish"), { count: null, detail: "Chartink source unavailable" });
});

test("trigger and RSI Edge previews exclude below-floor and failed-source rows", () => {
  const scanners = { results: { range: [{ symbol: "AAA", passesFloor: true }, { symbol: "THIN", passesFloor: false }], nr7: [], fall4: [], rsidiv: [] } };
  const rsiEdge = {
    scanners: { "daily-bullish": { rows: [{ symbol: "BBB" }, { symbol: "BBB" }, { symbol: "CCC" }] } },
    errors: { bearish: "timeout" },
  };
  const trigger = SCANNER_DIRECTORY.find((entry) => entry.id === "trigger-range");
  const edge = SCANNER_DIRECTORY.find((entry) => entry.id === "rsi-edge-daily-bullish");
  const failedEdge = SCANNER_DIRECTORY.find((entry) => entry.id === "rsi-edge-bearish");
  assert.ok(trigger && edge && failedEdge);
  assert.deepEqual(directoryPreviewSymbols(trigger, null, scanners, null), ["AAA"]);
  assert.deepEqual(directoryPreviewSymbols(edge, null, null, rsiEdge), ["BBB", "CCC"]);
  assert.deepEqual(directoryPreviewSymbols(failedEdge, null, null, rsiEdge), []);
});
