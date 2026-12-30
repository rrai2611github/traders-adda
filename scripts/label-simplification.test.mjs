import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TOP_PICK_STATUS_LABEL } from "../src/lib/screen/topPicks.ts";
import { BREAKOUT_STATES, PHASE_BY_STATE } from "../src/lib/screen/breakoutState.ts";
import { formatChartEvidence } from "../src/lib/screen/chartEvidence.ts";

const playbook = readFileSync(new URL("../src/components/PlaybookPage.tsx", import.meta.url), "utf8");
const today = readFileSync(new URL("../src/components/TodayBoard.tsx", import.meta.url), "utf8");

test("Top Picks tags never impersonate the canonical Buy ready status", () => {
  assert.equal(TOP_PICK_STATUS_LABEL.ready, "Near pivot");
  assert.equal(TOP_PICK_STATUS_LABEL.broke, "Just broke out");
  assert.ok(Object.values(TOP_PICK_STATUS_LABEL).every((label) => label !== "Buy ready"));
});

test("nine fine breakout states collapse into four coarse phases", () => {
  const phases = new Set(Object.values(PHASE_BY_STATE));
  assert.deepEqual([...phases].sort(), ["Breakout", "Climbing", "Forming", "Played out"]);
  for (const key of Object.keys(BREAKOUT_STATES)) {
    assert.ok(phases.has(PHASE_BY_STATE[key]), `missing coarse phase for ${key}`);
  }
});

test("chart evidence is one descriptive line and handles missing layers", () => {
  assert.equal(formatChartEvidence({ pn: null }), "Not enough history for chart evidence yet");
  assert.equal(
    formatChartEvidence({ pn: { p: 6, n: 2, tilt: 72 }, paGrade: "A", paScore: 84, oscillatorScore: 11, confluenceBullCount: 3 }),
    "+6 / −2 (tilt +72) · PA A (84) · Momentum Strong · 3/5 scanner families",
  );
  assert.equal(
    formatChartEvidence({ pn: { p: 1, n: 5, tilt: -40 }, oscillatorScore: -6 }),
    "+1 / −5 (tilt −40) · Momentum Bearish",
  );
});

test("the Guide teaches one verdict plus three answers, and Today shows no extra verdict chip", () => {
  const block = playbook.slice(playbook.indexOf("const OTHER_LABELS"), playbook.indexOf("const RECENT"));
  const rows = block.match(/^  \["\d · /gm) ?? [];
  assert.equal(rows.length, 3, "exactly three supporting answers in the Guide");
  assert.match(playbook, /One verdict plus three questions/);
  assert.match(playbook, /Near pivot/);
  assert.doesNotMatch(today, /VERDICT_STYLE/);
  assert.doesNotMatch(today, /analysis\.status/);
});
