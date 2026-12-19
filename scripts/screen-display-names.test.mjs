import test from "node:test";
import assert from "node:assert/strict";
import {
  canonicalizeScreenText,
  displayScreenName,
  displayScreenText,
  SCREEN_DISPLAY_NAME_MAP,
} from "../src/lib/screen/screenDisplayNames.ts";

test("screen labels map to branded UI names while preserving canonical names", () => {
  assert.equal(displayScreenName("Blue sky"), "TA Zenith");
  assert.equal(displayScreenName("multi-year"), "TA Horizon");
  assert.deepEqual(SCREEN_DISPLAY_NAME_MAP, {
    "Blue sky": "TA Zenith",
    "Multi-year breakouts": "TA Horizon",
  });
  assert.equal(displayScreenText("Blue sky + Multi-year breakouts"), "TA Zenith + TA Horizon");
  assert.equal(canonicalizeScreenText("TA Zenith / TA Horizon"), "Blue sky / Multi-year breakouts");
  assert.equal(displayScreenName("VCP"), "VCP");
});
