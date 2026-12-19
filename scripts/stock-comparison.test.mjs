import test from "node:test";
import assert from "node:assert/strict";
import { MAX_COMPARISON_SYMBOLS, toggleComparisonSymbol } from "../src/lib/screen/stockComparison.ts";

test("comparison selection toggles symbols case-insensitively and normalizes duplicates", () => {
  assert.deepEqual(toggleComparisonSymbol(["tcs"], "TCS"), []);
  assert.deepEqual(toggleComparisonSymbol(["tcs", "TCS"], "infy"), ["TCS", "INFY"]);
});

test("comparison selection is capped without preventing removals", () => {
  const four = ["A", "B", "C", "D"];
  assert.equal(four.length, MAX_COMPARISON_SYMBOLS);
  assert.deepEqual(toggleComparisonSymbol(four, "E"), four);
  assert.deepEqual(toggleComparisonSymbol(four, "B"), ["A", "C", "D"]);
});
