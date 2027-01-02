import test from "node:test";
import assert from "node:assert/strict";
import { buildPlanAlertEmail, buildPlanAlertText, planAlertDedupeKey } from "../src/lib/plans/planAlerts.ts";
import {
  deliverPendingPlanAlertEmails,
  getPlanAlertPreferences,
  listUserPlanAlerts,
  markUserPlanAlertsRead,
  setPlanAlertPreferences,
} from "../src/lib/plans/planAlertServer.ts";
import { evaluateActiveUserPlansFromSnapshot, evaluateUserPlansWithAlerts, setUserPlanStatus } from "../src/lib/plans/planEvaluation.ts";

const SESSION = "2026-12-11";
const NOW = Date.parse(`${SESSION}T18:00:00+05:30`);
const CANDLE_T = Date.parse(`${SESSION}T15:00:00+05:30`);

function plan(id, userId, symbol, overrides = {}) {
  return {
    id, user_id: userId, symbol, name: `${symbol} Ltd`, horizon: "swing", status: "watching",
    trigger_price: 100, stop_price: 90, target1_price: 115, target2_price: 125,
    quantity: 10, risk_amount: 100, note: "", source: "manual", status_note: "",
    status_price: null, status_at: null, last_evaluated_at: null, last_evaluated_price: null,
    plan_payload: {}, created_at: new Date(CANDLE_T - 86_400_000).toISOString(),
    updated_at: new Date(CANDLE_T - 86_400_000).toISOString(),
    ...overrides,
  };
}

function fakeDatabase() {
  const plans = new Map();
  const preferences = new Map();
  const deliveries = new Map();
  const users = new Map();
  let nextDeliveryId = 1;

  const db = {
    plans, preferences, deliveries, users,
    async query(sql, values = []) {
      if (sql.includes("SELECT DISTINCT user_id FROM user_plans")) {
        const ids = new Set([...plans.values()].filter((p) => ["watching", "triggered", "active"].includes(p.status)).map((p) => p.user_id));
        return { rows: [...ids].map((user_id) => ({ user_id })), rowCount: ids.size };
      }
      if (sql.includes("FROM user_plans WHERE user_id = $1 ORDER BY")) {
        const rows = [...plans.values()].filter((p) => p.user_id === values[0]);
        rows.sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id - a.id);
        return { rows: rows.slice(0, 200), rowCount: rows.length };
      }
      if (sql.includes("FROM user_plans WHERE id = $1 AND user_id = $2")) {
        const row = plans.get(values[0]);
        return { rows: row && row.user_id === values[1] ? [{ ...row }] : [], rowCount: row && row.user_id === values[1] ? 1 : 0 };
      }
      if (sql.includes("FROM user_plans WHERE id=$1 AND user_id=$2")) {
        const row = plans.get(values[0]);
        return { rows: row && row.user_id === values[1] ? [{ id: row.id, status: row.status }] : [], rowCount: row && row.user_id === values[1] ? 1 : 0 };
      }
      if (sql.startsWith("UPDATE user_plans SET status=$3, status_note=$4, status_at=now()")) {
        const row = plans.get(values[0]);
        if (!row || row.user_id !== values[1]) return { rows: [], rowCount: 0 };
        Object.assign(row, {
          status: values[2], status_note: values[3], status_at: new Date(NOW).toISOString(),
          updated_at: new Date(NOW).toISOString(),
        });
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (sql.startsWith("UPDATE user_plans SET status=$3")) {
        const row = plans.get(values[0]);
        if (!row || row.user_id !== values[1]) return { rows: [], rowCount: 0 };
        Object.assign(row, {
          status: values[2], status_note: values[3], status_price: values[4],
          status_at: new Date(values[5]).toISOString(), last_evaluated_at: new Date(values[6]).toISOString(),
          last_evaluated_price: values[7], updated_at: new Date(NOW).toISOString(),
        });
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (sql.startsWith("UPDATE user_plans SET last_evaluated_at=")) {
        const row = plans.get(values[0]);
        if (!row || row.user_id !== values[1]) return { rows: [], rowCount: 0 };
        if (!["watching", "triggered", "active"].includes(row.status)) return { rows: [], rowCount: 0 };
        row.last_evaluated_at = new Date(values[2]).toISOString();
        row.last_evaluated_price = values[3];
        row.updated_at = new Date(NOW).toISOString();
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (sql.startsWith("SELECT in_app, email FROM user_plan_alert_preferences")) {
        const pref = preferences.get(values[0]);
        return { rows: pref ? [{ in_app: pref.in_app, email: pref.email }] : [], rowCount: pref ? 1 : 0 };
      }
      if (sql.startsWith("INSERT INTO user_plan_alert_preferences")) {
        preferences.set(values[0], { in_app: values[1], email: values[2] });
        return { rows: [], rowCount: 1 };
      }
      if (sql.startsWith("INSERT INTO user_plan_alert_deliveries")) {
        const [userId, planId, symbol, sessionDate, dedupeKey, fromStatus, toStatus, statusPrice, statusNote, title, detail, inApp, emailStatus] = values;
        if ([...deliveries.values()].some((d) => d.user_id === userId && d.dedupe_key === dedupeKey)) {
          return { rows: [], rowCount: 0 };
        }
        const id = nextDeliveryId++;
        deliveries.set(id, {
          id, user_id: userId, plan_id: planId, symbol, session_date: sessionDate, dedupe_key: dedupeKey,
          from_status: fromStatus, to_status: toStatus, status_price: statusPrice, status_note: statusNote,
          title, detail, in_app: inApp, email_status: emailStatus, email_attempts: 0,
          provider_message_id: null, last_error: null, read_at: null,
          email_sent_at: null, created_at: new Date(NOW).toISOString(),
        });
        return { rows: [{ id }], rowCount: 1 };
      }
      if (sql.includes("FROM user_plan_alert_deliveries") && sql.includes("WHERE user_id = $1 AND in_app = true")) {
        const rows = [...deliveries.values()].filter((d) => d.user_id === values[0] && d.in_app);
        rows.sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);
        return { rows: rows.slice(0, values[1] ?? 50), rowCount: rows.length };
      }
      if (sql.startsWith("UPDATE user_plan_alert_deliveries SET read_at")) {
        let count = 0;
        for (const d of deliveries.values()) {
          if (d.user_id === values[0] && d.in_app && !d.read_at) { d.read_at = new Date(NOW).toISOString(); count += 1; }
        }
        return { rows: [], rowCount: count };
      }
      if (sql.startsWith("WITH candidates AS (")) {
        const candidates = [...deliveries.values()]
          .filter((d) => ["pending", "failed"].includes(d.email_status) && d.email_attempts < values[0])
          .filter((d) => plans.has(d.plan_id) && plans.get(d.plan_id).user_id === d.user_id)
          .filter((d) => {
            const u = users.get(d.user_id);
            const p = preferences.get(d.user_id);
            return u && u.emailVerified === true && !u.banned && u.email && p?.email === true;
          })
          .sort((a, b) => a.id - b.id)
          .slice(0, values[1])
          .map((d) => ({ ...d, email: users.get(d.user_id).email, id: d.id }));
        for (const d of candidates) {
          const row = deliveries.get(d.id);
          row.email_status = "sending";
          row.email_attempts += 1;
          row.last_error = null;
        }
        return { rows: candidates, rowCount: candidates.length };
      }
      if (sql.includes("SET email_status = 'sent'")) {
        const row = deliveries.get(values[0]);
        if (!row) return { rows: [], rowCount: 0 };
        row.email_status = "sent";
        row.provider_message_id = values[2];
        row.email_sent_at = new Date(NOW).toISOString();
        row.last_error = null;
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes("SET email_status = 'failed'")) {
        const row = deliveries.get(values[0]);
        if (!row) return { rows: [], rowCount: 0 };
        row.email_status = "failed";
        row.last_error = values[1];
        return { rows: [], rowCount: 1 };
      }
      throw new Error(`Unexpected SQL in fake database: ${sql.slice(0, 140)}`);
    },
  };
  return db;
}

function snapshot(prices) {
  const candle = (close) => ({ t: CANDLE_T, open: close, high: close, low: close, close, volume: 100 });
  return {
    providerId: "yahoo",
    sessionDateKey: SESSION,
    completedAt: CANDLE_T,
    benchmark: [candle(25000)],
    histories: new Map(Object.entries(prices).map(([symbol, close]) => [symbol, [candle(close)]])),
  };
}

function withEmailEnv(fn) {
  const prev = { RESEND_API_KEY: process.env.RESEND_API_KEY, EMAIL_FROM: process.env.EMAIL_FROM };
  process.env.RESEND_API_KEY = "test-key";
  process.env.EMAIL_FROM = "alerts@example.com";
  return Promise.resolve().then(fn).finally(() => {
    for (const [key, value] of Object.entries(prev)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

function mockResend(handler) {
  const prevFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init, body: JSON.parse(String(init.body)) });
    return handler(calls.length - 1);
  };
  return { calls, restore: () => { globalThis.fetch = prevFetch; } };
}

test("plan alert dedupe key and copy state the observed level and completed-session context", () => {
  assert.equal(planAlertDedupeKey(SESSION, 7, "hit_t1"), `${SESSION}:auto:plan:7:hit_t1`);
  const plan = { id: 7, symbol: "ITC", name: "ITC Ltd", triggerPrice: 190, stopPrice: 180, target1Price: 210, target2Price: 230, statusNote: "Price hit target 1 (210).", statusPrice: 211.5 };
  const text = buildPlanAlertText({ plan, fromStatus: "triggered", toStatus: "hit_t1", sessionDate: SESSION });
  assert.equal(text.title, "ITC · Hit T1");
  assert.match(text.detail, /moved from Triggered to Hit T1/);
  assert.match(text.detail, /Price hit target 1 \(210\)/);
  assert.match(text.detail, /Observed close ₹211\.50/);
  assert.match(text.detail, /Session: 2026-12-11/);
  const email = buildPlanAlertEmail({ plan, ...text, toStatus: "hit_t1", sessionDate: SESSION });
  assert.equal(email.subject, "[My Plans] ITC · Hit T1");
  assert.match(email.html, /₹190\.00/);
  assert.match(email.html, /https:\/\/traderspro\.trade\/plans/);
  assert.match(email.html, /not investment advice/i);
  assert.match(email.text, /completed-session closes, not actual fills/);
  const unsafe = buildPlanAlertEmail({
    ...buildPlanAlertText({ plan: { ...plan, name: "<b>ITC & Co</b>" }, fromStatus: "watching", toStatus: "hit_t1", sessionDate: SESSION }),
    plan: { ...plan, name: "<b>ITC & Co</b>" },
    toStatus: "hit_t1",
    sessionDate: SESSION,
  });
  assert.doesNotMatch(unsafe.html, /<b>ITC & Co<\/b>/);
  assert.match(unsafe.html, /&lt;b&gt;ITC &amp; Co&lt;\/b&gt;/);
});

test("scheduled evaluation creates deduped alerts, respects per-user email opt-in, and sends branded HTML", async () => {
  await withEmailEnv(async () => {
    const db = fakeDatabase();
    db.users.set("u1", { email: "one@example.com", emailVerified: true, banned: false });
    db.users.set("u2", { email: "two@example.com", emailVerified: true, banned: false });
    db.plans.set(1, plan(1, "u1", "AAA"));
    db.plans.set(2, plan(2, "u2", "BBB"));
    await setPlanAlertPreferences("u1", { inApp: true, email: true }, db);
    await setPlanAlertPreferences("u2", { inApp: true, email: false }, db);

    const mock = mockResend(() => Promise.resolve(new Response(JSON.stringify({ id: "msg-1" }), { status: 200 })));
    try {
      const first = await evaluateActiveUserPlansFromSnapshot(snapshot({ AAA: 115.5, BBB: 89 }), NOW, db);
      assert.equal(first.skippedReason, null);
      assert.equal(first.evaluatedAccounts, 2);
      assert.equal(first.alertsRecorded, 2);
      assert.equal(first.alertEmailsSent, 1);
      assert.equal(db.plans.get(1).status, "hit_t1");
      assert.equal(db.plans.get(2).status, "stopped");
      assert.equal(mock.calls.length, 1);
      assert.equal(mock.calls[0].body.to[0], "one@example.com");
      assert.equal(mock.calls[0].body.subject, "[My Plans] AAA · Hit T1");
      assert.match(mock.calls[0].body.html, /My Plans status alert/);
      assert.match(mock.calls[0].body.html, /cid:traders-adda-logo/);
      assert.ok(mock.calls[0].init.headers["Idempotency-Key"]);
      assert.equal([...db.deliveries.values()].filter((d) => d.email_status === "sent").length, 1);
      assert.equal([...db.deliveries.values()].filter((d) => d.email_status === "not_requested").length, 1);

      const alerts = await listUserPlanAlerts("u1", db);
      assert.equal(alerts.length, 1);
      assert.equal(alerts[0].toStatus, "hit_t1");
      assert.equal(alerts[0].readAt, null);
      assert.equal(await markUserPlanAlertsRead("u1", db), 1);
      assert.equal((await listUserPlanAlerts("u1", db))[0].readAt, new Date(NOW).toISOString());

      // Retrying the same snapshot must not duplicate status changes or email.
      const second = await evaluateActiveUserPlansFromSnapshot(snapshot({ AAA: 115.5, BBB: 89 }), NOW, db);
      assert.equal(second.alertsRecorded, 0);
      assert.equal(mock.calls.length, 1);
      assert.equal(db.deliveries.size, 2);
    } finally {
      mock.restore();
    }
  });
});

test("stale or unverified accounts never queue or receive email; failed sends retry without resending", async () => {
  await withEmailEnv(async () => {
    const db = fakeDatabase();
    db.users.set("u1", { email: "one@example.com", emailVerified: false, banned: false });
    db.users.set("u2", { email: "two@example.com", emailVerified: true, banned: true });
    db.plans.set(1, plan(1, "u1", "AAA"));
    db.plans.set(2, plan(2, "u2", "BBB"));
    await setPlanAlertPreferences("u1", { email: true }, db);
    await setPlanAlertPreferences("u2", { email: true }, db);

    // Mock / non-fresh snapshots never evaluate plans or emit alerts.
    const stale = await evaluateActiveUserPlansFromSnapshot(
      { ...snapshot({ AAA: 130, BBB: 130 }), providerId: "mock" },
      NOW,
      db,
    );
    assert.ok(stale.skippedReason);
    assert.equal(stale.alertsRecorded, 0);
    assert.equal(db.deliveries.size, 0);

    const result = await evaluateActiveUserPlansFromSnapshot(snapshot({ AAA: 130, BBB: 130 }), NOW, db);
    assert.equal(result.alertsRecorded, 2);
    assert.equal(result.alertEmailsSent, 0);
    assert.equal([...db.deliveries.values()].every((d) => d.email_status === "pending"), true);

    // Unverified/banned users stay excluded; opting in alone is not enough.
    const noSend = await deliverPendingPlanAlertEmails(db);
    assert.deepEqual(noSend, { attempted: 0, sent: 0, failed: 0 });

    db.users.get("u1").emailVerified = true;
    let failNext = true;
    const mock = mockResend((index) => {
      if (failNext) return Promise.resolve(new Response(JSON.stringify({ message: "temporary provider error" }), { status: 429 }));
      return Promise.resolve(new Response(JSON.stringify({ id: `msg-${index}` }), { status: 200 }));
    });
    try {
      const first = await deliverPendingPlanAlertEmails(db);
      assert.equal(first.failed, 1);
      assert.equal(db.deliveries.get(1).email_status, "failed");
      assert.equal(db.deliveries.get(1).email_attempts, 1);
      const idempotencyFirst = mock.calls[0].init.headers["Idempotency-Key"];

      failNext = false;
      const second = await deliverPendingPlanAlertEmails(db);
      assert.equal(second.sent, 1);
      assert.equal(db.deliveries.get(1).email_status, "sent");
      assert.equal(db.deliveries.get(1).email_attempts, 2);
      assert.equal(mock.calls.length, 2);
      assert.equal(mock.calls[1].init.headers["Idempotency-Key"], idempotencyFirst);

      const third = await deliverPendingPlanAlertEmails(db);
      assert.equal(third.attempted, 0);
    } finally {
      mock.restore();
    }
  });
});

test("manual invalidation creates one alert per session and respects in-app opt-out", async () => {
  await withEmailEnv(async () => {
    const db = fakeDatabase();
    db.users.set("u1", { email: "one@example.com", emailVerified: true, banned: false });
    db.plans.set(1, plan(1, "u1", "AAA", { status: "active" }));
    await setPlanAlertPreferences("u1", { inApp: false, email: false }, db);

    const updated = await setUserPlanStatus("u1", 1, "invalidated", "Thesis broke.", db);
    assert.equal(updated.status, "invalidated");
    assert.equal(db.deliveries.size, 1);
    const alert = [...db.deliveries.values()][0];
    assert.equal(alert.in_app, false);
    assert.equal(alert.email_status, "not_requested");
    assert.match(alert.title, /Invalidated/);
    assert.equal((await listUserPlanAlerts("u1", db)).length, 0);

    // Repeated manual action on the same day does not spam the audit/alert table.
    await setUserPlanStatus("u1", 1, "closed", "Closed manually.", db);
    assert.equal(db.deliveries.size, 2);
    await setUserPlanStatus("u1", 1, "closed", "Closed again.", db);
    assert.equal(db.deliveries.size, 2);
    assert.equal(await getPlanAlertPreferences("u1", db).then((p) => p.inApp), false);
  });
});
