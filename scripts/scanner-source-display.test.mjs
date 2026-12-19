import test from "node:test";
import assert from "node:assert/strict";
import { displayScannerSourceText } from "../src/lib/screen/scannerSourceDisplay.ts";

test("scanner source attribution is restricted to administrators", () => {
  assert.equal(displayScannerSourceText("Chartink clause", true), "Chartink clause");
  assert.equal(displayScannerSourceText("Chartink clause", false), "External scanner clause");
  assert.equal(displayScannerSourceText("Chartink's public scan results", false), "External scanner's public scan results");
  assert.equal(displayScannerSourceText("Open https://chartink.com/screener/example", false), "Open external scanner");
  assert.equal(displayScannerSourceText("www.chartink.com", false), "external scanner");
});
