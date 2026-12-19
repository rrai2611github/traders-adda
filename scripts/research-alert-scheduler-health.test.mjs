import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  initialResearchAlertSchedulerHealth,
  parseResearchAlertSchedulerHealth,
  readResearchAlertSchedulerHealth,
  updateResearchAlertSchedulerHealth,
} from "../src/lib/market/researchAlertSchedulerHealth.ts";

test("scheduler health starts in a waiting state with no recorded accounts", () => {
  const health = initialResearchAlertSchedulerHealth();
  assert.equal(health.status, "waiting");
  assert.equal(health.configuredAccounts, null);
  assert.match(health.message, /post-close scan/);
});

test("scheduler health parser accepts valid results and rejects malformed persisted data", () => {
  const health = {
    ...initialResearchAlertSchedulerHealth(),
    status: "retrying",
    updatedAt: "2026-12-19T10:00:00.000Z",
    sessionDateKey: "2026-12-19",
    configuredAccounts: 3,
    evaluatedAccounts: 2,
    failedAccounts: 1,
    retryAt: "2026-12-19T10:05:00.000Z",
    message: "Some accounts need a retry.",
  };
  assert.deepEqual(parseResearchAlertSchedulerHealth(health), health);
  assert.throws(
    () => parseResearchAlertSchedulerHealth({ ...health, failedAccounts: -1 }),
    /malformed/,
  );
});

test("scheduler health updates persist atomically and retain prior success details", async () => {
  const directory = await mkdtemp(join(tmpdir(), "research-alert-health-"));
  const file = join(directory, "health.json");
  try {
    const saved = await updateResearchAlertSchedulerHealth({
      status: "completed",
      sessionDateKey: "2026-12-19",
      lastSuccessfulSessionDateKey: "2026-12-19",
      lastSuccessfulAt: "2026-12-19T10:00:00.000Z",
      configuredAccounts: 3,
      evaluatedAccounts: 3,
      failedAccounts: 0,
      message: "All accounts evaluated.",
    }, file);
    await updateResearchAlertSchedulerHealth({
      status: "retrying",
      failedAccounts: 1,
      retryAt: "2026-12-19T10:05:00.000Z",
      message: "One account needs a retry.",
    }, file);
    const loaded = await readResearchAlertSchedulerHealth(file);

    assert.equal(saved.status, "completed");
    assert.equal(loaded.status, "retrying");
    assert.equal(loaded.lastSuccessfulSessionDateKey, "2026-12-19");
    assert.equal(loaded.evaluatedAccounts, 3);
    assert.equal(loaded.failedAccounts, 1);
    assert.equal(JSON.parse(await readFile(file, "utf8")).version, 1);
  } finally {
    await rm(file, { force: true });
    await rmdir(directory);
  }
});
