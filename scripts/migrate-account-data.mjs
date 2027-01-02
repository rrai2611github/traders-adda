import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required to create account data tables.");

const pool = new pg.Pool({ connectionString, max: 2 });
try {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_watchlists (
      user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
      symbols jsonb NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_saved_scans (
      user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
      scans jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(scans) = 'array'),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_research_alert_preferences (
      user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
      preferences jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(preferences) = 'object'),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_research_alert_state (
      user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
      session_date date NOT NULL,
      state jsonb NOT NULL CHECK (jsonb_typeof(state) = 'object'),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_research_alert_events (
      id bigserial PRIMARY KEY,
      user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
      session_date date NOT NULL,
      dedupe_key text NOT NULL,
      kind text NOT NULL,
      payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
      read_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (user_id, dedupe_key)
    )
  `);
  await pool.query("CREATE INDEX IF NOT EXISTS user_research_alert_events_history_idx ON user_research_alert_events (user_id, session_date DESC, id DESC)");
  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_positions (
      user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
      holdings jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(holdings) = 'array'),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_strategy_trackers (
      user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
      config jsonb CHECK (config IS NULL OR jsonb_typeof(config) = 'object'),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_plans (
      id bigserial PRIMARY KEY,
      user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
      symbol text NOT NULL,
      name text NOT NULL DEFAULT '',
      horizon text NOT NULL DEFAULT 'swing',
      status text NOT NULL DEFAULT 'watching' CHECK (status IN ('watching','triggered','active','hit_t1','hit_t2','stopped','invalidated','closed','expired')),
      trigger_price double precision,
      stop_price double precision,
      target1_price double precision,
      target2_price double precision,
      quantity integer,
      risk_amount double precision,
      note text NOT NULL DEFAULT '',
      source text NOT NULL DEFAULT 'manual',
      plan_payload jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(plan_payload) = 'object'),
      status_note text NOT NULL DEFAULT '',
      status_price double precision,
      status_at timestamptz,
      last_evaluated_at timestamptz,
      last_evaluated_price double precision,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await pool.query("CREATE INDEX IF NOT EXISTS user_plans_user_updated_idx ON user_plans (user_id, updated_at DESC, id DESC)");
  await pool.query("CREATE INDEX IF NOT EXISTS user_plans_user_status_idx ON user_plans (user_id, status, updated_at DESC)");
  await pool.query("CREATE INDEX IF NOT EXISTS user_plans_user_symbol_idx ON user_plans (user_id, symbol, updated_at DESC)");
  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_plan_alert_preferences (
      user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
      in_app boolean NOT NULL DEFAULT true,
      email boolean NOT NULL DEFAULT false,
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_plan_alert_deliveries (
      id bigserial PRIMARY KEY,
      user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
      plan_id bigint NOT NULL REFERENCES user_plans(id) ON DELETE CASCADE,
      symbol text NOT NULL,
      session_date date NOT NULL,
      dedupe_key text NOT NULL,
      from_status text NOT NULL,
      to_status text NOT NULL,
      status_price double precision,
      status_note text NOT NULL DEFAULT '',
      title text NOT NULL DEFAULT '',
      detail text NOT NULL DEFAULT '',
      in_app boolean NOT NULL DEFAULT true,
      email_status text NOT NULL DEFAULT 'not_requested'
        CHECK (email_status IN ('not_requested','pending','sending','sent','failed','skipped')),
      email_attempts integer NOT NULL DEFAULT 0 CHECK (email_attempts >= 0),
      provider_message_id text,
      last_error text,
      read_at timestamptz,
      email_sent_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (user_id, dedupe_key)
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_notification_preferences (
      user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
      research_in_app boolean NOT NULL DEFAULT true,
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await pool.query("CREATE INDEX IF NOT EXISTS user_plan_alert_history_idx ON user_plan_alert_deliveries (user_id, session_date DESC, id DESC)");
  await pool.query("CREATE INDEX IF NOT EXISTS user_plan_alert_email_pending_idx ON user_plan_alert_deliveries (email_status, created_at) WHERE email_status IN ('pending','sending','failed')");
  await pool.query(`
    CREATE TABLE IF NOT EXISTS top10_research_snapshots (
      session_date date PRIMARY KEY,
      scanned_at timestamptz NOT NULL,
      breadth_percent double precision CHECK (breadth_percent IS NULL OR breadth_percent BETWEEN 0 AND 100),
      source_id text NOT NULL,
      entries jsonb NOT NULL CHECK (jsonb_typeof(entries) = 'array')
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS signal_calls (
      id text PRIMARY KEY,
      symbol text NOT NULL,
      session_date date NOT NULL,
      surface text NOT NULL,
      called_at timestamptz NOT NULL,
      payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object')
    )
  `);
  await pool.query("CREATE INDEX IF NOT EXISTS signal_calls_symbol_idx ON signal_calls (symbol, session_date DESC, called_at DESC)");
  await pool.query("CREATE INDEX IF NOT EXISTS signal_calls_called_at_idx ON signal_calls (called_at DESC)");
  await pool.query(`
    CREATE TABLE IF NOT EXISTS research_signal_evidence (
      id text PRIMARY KEY,
      symbol text NOT NULL,
      session_date date NOT NULL,
      surface text NOT NULL CHECK (surface IN ('top-10-research','qualifies')),
      horizon text NOT NULL CHECK (horizon IN ('short','mid','long')),
      source_id text NOT NULL,
      captured_at timestamptz NOT NULL,
      snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
      outcomes jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(outcomes) = 'object'),
      UNIQUE (session_date, symbol, surface, horizon, source_id)
    )
  `);
  await pool.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'research_signal_evidence'::regclass
          AND conname = 'research_signal_evidence_surface_check'
          AND pg_get_constraintdef(oid) LIKE '%''traders-adda-picks''%'
      ) THEN
        ALTER TABLE research_signal_evidence
          DROP CONSTRAINT IF EXISTS research_signal_evidence_surface_check;
        ALTER TABLE research_signal_evidence
          ADD CONSTRAINT research_signal_evidence_surface_check
          CHECK (surface IN ('top-10-research','qualifies','traders-adda-picks'));
      END IF;

      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'research_signal_evidence'::regclass
          AND conname = 'research_signal_evidence_horizon_check'
          AND pg_get_constraintdef(oid) LIKE '%''pick''%'
      ) THEN
        ALTER TABLE research_signal_evidence
          DROP CONSTRAINT IF EXISTS research_signal_evidence_horizon_check;
        ALTER TABLE research_signal_evidence
          ADD CONSTRAINT research_signal_evidence_horizon_check
          CHECK (horizon IN ('short','mid','long','pick'));
      END IF;
    END
    $$;
  `);
  await pool.query("CREATE INDEX IF NOT EXISTS research_signal_evidence_cohort_idx ON research_signal_evidence (surface, horizon, session_date DESC, source_id)");
  await pool.query("CREATE INDEX IF NOT EXISTS research_signal_evidence_pending_idx ON research_signal_evidence (session_date) WHERE outcomes->'5'->>'state' = 'pending' OR outcomes->'20'->>'state' = 'pending' OR outcomes->'60'->>'state' = 'pending'");
  // One-time backfill from the old local cache. Existing ids win, so this never rewrites a stored call.
  const legacyCalls = join(process.cwd(), ".cache", "signal-calls.jsonl");
  if (existsSync(legacyCalls)) {
    try {
      let migrated = 0;
      for (const line of readFileSync(legacyCalls, "utf8").split(/\r?\n/)) {
        if (!line.trim()) continue;
        const call = JSON.parse(line);
        if (!call?.id || !call?.symbol || !call?.sessionDate || !call?.surface || !Number.isFinite(call?.calledAt)) continue;
        const result = await pool.query(
          `INSERT INTO signal_calls (id, symbol, session_date, surface, called_at, payload)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb)
           ON CONFLICT (id) DO NOTHING`,
          [call.id, call.symbol, call.sessionDate, call.surface, new Date(call.calledAt).toISOString(), JSON.stringify(call)],
        );
        migrated += result.rowCount ?? 0;
      }
      if (migrated > 0) console.log(`[signal-calls] migrated ${migrated} cached call(s) into Postgres.`);
    } catch (error) {
      console.warn("[signal-calls] cache backfill skipped:", error instanceof Error ? error.message : error);
    }
  }
  await pool.query(`
    CREATE TABLE IF NOT EXISTS account_visits (
      user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
      visit_date date NOT NULL,
      first_seen_at timestamptz NOT NULL DEFAULT now(),
      last_seen_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, visit_date)
    )
  `);
  await pool.query("CREATE INDEX IF NOT EXISTS account_visits_visit_date_idx ON account_visits (visit_date)");
  await pool.query(`
    CREATE TABLE IF NOT EXISTS admin_audit_events (
      id bigserial PRIMARY KEY,
      actor_user_id text NOT NULL,
      actor_email text NOT NULL,
      target_user_id text NOT NULL,
      target_email text NOT NULL,
      action text NOT NULL CHECK (action IN ('role_changed', 'account_disabled', 'account_enabled')),
      details jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(details) = 'object'),
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await pool.query("CREATE INDEX IF NOT EXISTS admin_audit_events_created_at_idx ON admin_audit_events (created_at DESC, id DESC)");
  await pool.query(`
    CREATE TABLE IF NOT EXISTS product_update_announcements (
      deployment_id text PRIMARY KEY,
      project_id text NOT NULL,
      environment_id text NOT NULL,
      service_id text NOT NULL,
      commit_sha text NOT NULL DEFAULT '',
      commit_message text NOT NULL DEFAULT '',
      status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'failed')),
      attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
      lease_until timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS product_update_email_deliveries (
      deployment_id text NOT NULL REFERENCES product_update_announcements(deployment_id) ON DELETE CASCADE,
      user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
      status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'skipped')),
      attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
      provider_message_id text,
      last_error text,
      updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (deployment_id, user_id)
    )
  `);
  await pool.query("CREATE INDEX IF NOT EXISTS product_update_email_deliveries_pending_idx ON product_update_email_deliveries (deployment_id, status, updated_at)");
  console.log("Account data, research history, and deployment update email tables are ready.");
} finally {
  await pool.end();
}
