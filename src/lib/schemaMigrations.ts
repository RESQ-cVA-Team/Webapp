import type { Pool } from "pg";

/** One forward-only change to a component's tables, applied once per database, in version order. */
export type Migration = { version: number; name: string; sql: string };

// Serializes migration runs on one database: Webapp processes that start together wait for each other.
const MIGRATION_LOCK_KEY = 4_172_031_208;

export const FEEDBACK_MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: "initial schema",
    sql: `
      CREATE TABLE IF NOT EXISTS message_feedback (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        user_email TEXT,
        user_name TEXT,
        thread_id INTEGER NOT NULL,
        thread_name TEXT,
        message_key TEXT NOT NULL,
        message_text TEXT NOT NULL,
        rating TEXT NOT NULL,
        detail_text TEXT,
        include_conversation_context BOOLEAN NOT NULL DEFAULT TRUE,
        conversation_context_json JSONB,
        submission_context_json JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_message_feedback_thread_created_at ON message_feedback(thread_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_message_feedback_rating_created_at ON message_feedback(rating, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_message_feedback_user_thread_message ON message_feedback(user_id, thread_id, message_key);

      CREATE TABLE IF NOT EXISTS feedback_issue_selection (
        feedback_id TEXT NOT NULL REFERENCES message_feedback(id) ON DELETE CASCADE,
        tag TEXT NOT NULL,
        PRIMARY KEY (feedback_id, tag)
      );
      CREATE INDEX IF NOT EXISTS idx_feedback_issue_selection_tag ON feedback_issue_selection(tag);

      CREATE TABLE IF NOT EXISTS feedback_service_snapshot (
        id BIGSERIAL PRIMARY KEY,
        feedback_id TEXT NOT NULL REFERENCES message_feedback(id) ON DELETE CASCADE,
        service TEXT NOT NULL,
        version TEXT,
        commit_sha TEXT,
        image_tag TEXT,
        model_name TEXT,
        metadata_json JSONB
      );
      CREATE INDEX IF NOT EXISTS idx_feedback_service_snapshot_service ON feedback_service_snapshot(service);
    `,
  },
];

export const INTERACTION_LOG_MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: "initial schema",
    sql: `
      CREATE TABLE IF NOT EXISTS interaction_log_entry (
        id TEXT PRIMARY KEY,
        identity_mode TEXT NOT NULL,
        user_sub TEXT,
        user_email TEXT,
        user_name TEXT,
        user_pseudonym TEXT,
        thread_id INTEGER,
        sender_id TEXT NOT NULL UNIQUE,
        captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        source TEXT NOT NULL,
        trace_id TEXT,
        history_json JSONB NOT NULL,
        service_snapshots_json JSONB,
        expires_at TIMESTAMPTZ NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_interaction_log_expires_at ON interaction_log_entry(expires_at);
      CREATE INDEX IF NOT EXISTS idx_interaction_log_captured_at ON interaction_log_entry(captured_at DESC);
      CREATE INDEX IF NOT EXISTS idx_interaction_log_user_email ON interaction_log_entry(user_email);

      CREATE TABLE IF NOT EXISTS interaction_log_settings (
        id TEXT PRIMARY KEY,
        master_enabled BOOLEAN NOT NULL DEFAULT FALSE,
        mode TEXT NOT NULL DEFAULT 'allowlist',
        allowlist_emails JSONB NOT NULL DEFAULT '[]',
        denylist_emails JSONB NOT NULL DEFAULT '[]',
        sample_percentage INTEGER NOT NULL DEFAULT 0,
        retention_days INTEGER NOT NULL DEFAULT 30,
        disclosure_enabled BOOLEAN NOT NULL DEFAULT TRUE,
        storage_identity_mode TEXT NOT NULL DEFAULT 'identified',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_by_email TEXT
      );
    `,
  },
];

function causeOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Applies the component's migrations the database does not have yet, all in one
 * transaction: either every one is applied and recorded in schema_migrations, or none.
 * Versions the database has beyond these, from a newer release, are left alone.
 */
export async function migrate(pool: Pool, component: string, migrations: Migration[]): Promise<void> {
  let step = "schema_migrations";
  const client = await pool.connect().catch((error: unknown) => {
    throw new Error(`Could not migrate the ${component} tables: no connection to the database (${causeOf(error)})`);
  });
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1)", [MIGRATION_LOCK_KEY]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        component TEXT NOT NULL,
        version INTEGER NOT NULL,
        name TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (component, version)
      )
    `);
    const applied = await client.query<{ version: number }>("SELECT version FROM schema_migrations WHERE component = $1", [component]);
    const appliedVersions = new Set(applied.rows.map((row) => row.version));

    for (const migration of [...migrations].sort((a, b) => a.version - b.version)) {
      if (appliedVersions.has(migration.version)) continue;
      step = `migration ${migration.version} (${migration.name})`;
      await client.query(migration.sql);
      await client.query("INSERT INTO schema_migrations (component, version, name) VALUES ($1, $2, $3)", [
        component,
        migration.version,
        migration.name,
      ]);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw new Error(`Could not migrate the ${component} tables, ${step} failed: ${causeOf(error)}`);
  } finally {
    client.release();
  }
}
