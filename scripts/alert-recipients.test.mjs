import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { formatRecipientSummary } from "../src/lib/alerts/recipients.ts";

test("recipient summary labels registered users, fallback, and empty lists", () => {
  assert.equal(formatRecipientSummary(["a@example.com"], "registered-users"), "1 verified registered user");
  assert.equal(formatRecipientSummary(["a@example.com", "b@example.com"], "registered-users"), "2 verified registered users");
  assert.equal(formatRecipientSummary(["a@example.com"], "email-to"), "EMAIL_TO (1 address)");
  assert.equal(formatRecipientSummary([], "none"), "no recipients");
});

test("scheduled recipients fall back to EMAIL_TO when no account DB is configured", () => {
  const recipients = new URL("../src/lib/alerts/recipients.ts", import.meta.url).href;
  const script = `
    import assert from "node:assert/strict";
    delete process.env.DATABASE_URL;
    process.env.EMAIL_TO = "first@example.com, FIRST@example.com, second@example.com";
    const { scheduledAlertRecipients } = await import(${JSON.stringify(recipients)});
    const delivery = await scheduledAlertRecipients();
    assert.equal(delivery.source, "email-to");
    assert.deepEqual(delivery.recipients, ["first@example.com", "second@example.com"]);
    delete process.env.EMAIL_TO;
    assert.deepEqual(await scheduledAlertRecipients(), { recipients: [], source: "none" });
  `;
  const result = spawnSync(process.execPath, ["--input-type=module", "--eval", script], {
    encoding: "utf8", timeout: 20_000,
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
});
