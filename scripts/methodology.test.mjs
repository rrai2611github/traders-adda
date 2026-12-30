import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  METHODOLOGY, METHODOLOGY_VERSION, LOOKS_FOR, DATA_TIMING, VERSIONED_RULES,
} from "../src/lib/screen/methodology.ts";
import { SETUP_BREADTH_MIN } from "../src/lib/screen/setupGate.ts";
import { LIQUIDITY_FLOOR, SCREEN_FLOOR } from "../src/lib/screen/liquidityFloor.ts";
import { READY_RULES } from "../src/lib/screen/readyToRun.ts";
import { STAGE2_BASE_RULES } from "../src/lib/screen/stage2Bases.ts";
import { MIN_RATED_SESSIONS } from "../src/lib/screen/unrated.ts";
import { MIN_SESSIONS as MIN_PROSCONS_SESSIONS } from "../src/lib/screen/prosCons.ts";
import { MAX_SCAN_AGE_MS, MAX_CLOSED_SCAN_AGE_MS, MAX_QUOTE_AGE_MS } from "../src/lib/screen/signalTrust.ts";
import { GLOSSARY } from "../src/lib/glossary.ts";

const allText = [
  ...LOOKS_FOR.flatMap((x) => [x.tag, x.looksFor, x.canMiss]),
  ...DATA_TIMING.flatMap((x) => [x.when, x.detail]),
  ...VERSIONED_RULES.flatMap((x) => [x.name, x.value]),
].join(" ");
const playbook = readFileSync(new URL("../src/components/PlaybookPage.tsx", import.meta.url), "utf8");
const term = readFileSync(new URL("../src/components/Term.tsx", import.meta.url), "utf8");

test("the guide has a version stamp and passes the live constants through", () => {
  assert.match(METHODOLOGY_VERSION, /^\d{4}\.\d{2}\.\d{2}$/);
  assert.equal(METHODOLOGY.version, METHODOLOGY_VERSION);
  assert.equal(METHODOLOGY.looksFor, LOOKS_FOR);
  assert.equal(METHODOLOGY.timing, DATA_TIMING);
  assert.equal(METHODOLOGY.rules, VERSIONED_RULES);
});

test("every threshold printed in the guide matches the code the checks run", () => {
  assert.ok(allText.includes(`${SETUP_BREADTH_MIN}%`), "market breadth gate");
  assert.ok(allText.includes(`${LIQUIDITY_FLOOR.mcapCr} Cr`), "market cap floor");
  assert.ok(allText.includes(`${LIQUIDITY_FLOOR.turnoverCr} Cr/day`), "turnover floor");
  assert.ok(allText.includes(`${SCREEN_FLOOR.turnoverCr} Cr/day`), "screen floor");
  assert.ok(allText.includes(`RS ≥ ${READY_RULES.minRs}`), "ready-to-run RS");
  assert.ok(allText.includes(`${READY_RULES.maxUnderPivot}%`), "ready-to-run pivot distance");
  assert.ok(allText.includes(`≥ ${STAGE2_BASE_RULES.minBreakoutSessions} sessions`), "base length");
  assert.ok(allText.includes(`${STAGE2_BASE_RULES.confirmVolumeRatio}x`), "breakout volume");
  assert.ok(allText.includes(`${MIN_RATED_SESSIONS} completed daily sessions`), "rating history");
  assert.ok(allText.includes(`${MIN_PROSCONS_SESSIONS} daily sessions`), "positives/negatives history");
  for (const ms of [MAX_SCAN_AGE_MS, MAX_CLOSED_SCAN_AGE_MS, MAX_QUOTE_AGE_MS]) {
    assert.ok(allText.includes(`${ms / 60_000} min`), `${ms / 60_000} minute freshness window`);
  }
});

test("each tag states both what it looks for and what it can miss", () => {
  assert.ok(LOOKS_FOR.length >= 10);
  const tags = new Set();
  for (const item of LOOKS_FOR) {
    assert.ok(item.tag && item.looksFor.length > 40 && item.canMiss.length > 40, item.tag);
    assert.equal(tags.has(item.tag), false, `duplicate tag ${item.tag}`);
    tags.add(item.tag);
  }
  assert.ok(tags.has("Positives and negatives"));
  assert.ok(tags.has("Swing stages (weekly)"));
  assert.ok(tags.has("Traders Adda Picks / Daily Brief Actionable"));
  assert.ok(tags.has("Changed since the previous close"));
  assert.ok(tags.has("Breakout checklist (chart tab)"));
  assert.ok(tags.has("Daily Market Brief"));
});

test("the timing table explains session hours, stale scans, blank fields and delivery flags", () => {
  const text = DATA_TIMING.map((x) => `${x.when} ${x.detail}`).join(" ");
  for (const fragment of [
    "09:15–15:30 IST", "09:00–09:15 IST", "stale", "delayed market feed",
    "not rated yet", "trading days only", "not backfilled", "off by default",
    "truncat", "₹",
  ]) assert.ok(text.includes(fragment), `data timing should mention "${fragment}"`);
});

test("the versioned rules carry the tested plan and the shared Top Picks rule", () => {
  const text = VERSIONED_RULES.map((x) => `${x.name} ${x.value}`).join(" ");
  for (const fragment of ["12% stop", "50-day average", "2% account risk", "20% single-stock cap", "10 positions", "3 new buys a day", "Up to 6 Near pivot / Just broke out", "Breakout checklist (chart tab)", METHODOLOGY_VERSION]) {
    assert.ok(text.includes(fragment), `versioned rules should mention "${fragment}"`);
  }
});

test("the wording stays research-only, with no forecasts or directives", () => {
  assert.doesNotMatch(allText, /guaranteed profit|buy now|recommended stock|will rise|sure thing/i);
  assert.match(allText, /not a (forecast|market forecast|probability of winning|buy\/sell signal)/i);
  assert.match(playbook, /not a SEBI-registered/i);
});

test("glossary tooltips carry the same looks-for / can-miss limits", () => {
  const withLimits = Object.values(GLOSSARY).filter((x) => x.looksFor || x.canMiss);
  assert.ok(withLimits.length >= 5);
  for (const item of withLimits) {
    assert.ok(item.looksFor && item.canMiss, item.name);
  }
  assert.match(term, /term\.looksFor/);
  assert.match(term, /term\.canMiss/);
});

test("the guide page renders all anchored sections in tab panels", () => {
  for (const fragment of [
    "#what-it-looks-for", "#data-timing", "#rules-version", "id=\"about\"", "id=\"size\"",
    "methodology.looksFor.map", "methodology.timing.map", "methodology.rules.map",
    "role=\"tablist\"", "hashchange",
  ]) assert.ok(playbook.includes(fragment), `playbook should include ${fragment}`);
  // Every deep link used elsewhere in the app belongs to a tab that can be activated.
  for (const anchor of ["what-it-looks-for", "data-timing", "rules-version", "about"]) {
    assert.match(playbook, new RegExp(`anchors: \\[.*"${anchor}"`), `guide tab should own #${anchor}`);
  }
});
