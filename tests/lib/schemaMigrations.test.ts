import { randomUUID } from "crypto";
import { Pool } from "pg";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { FEEDBACK_MIGRATIONS, INTERACTION_LOG_MIGRATIONS, migrate, type Migration } from "@/lib/schemaMigrations";

describe("migration lists", () => {
  it.each([
    ["feedback", FEEDBACK_MIGRATIONS],
    ["interaction_log", INTERACTION_LOG_MIGRATIONS],
  ])("number %s's migrations 1, 2, 3, … and name each", (_, migrations) => {
    expect(migrations.map((migration) => migration.version)).toEqual(migrations.map((_, index) => index + 1));
    for (const migration of migrations) expect(migration.name.trim()).not.toBe("");
  });
});

// Against a real Postgres, each test in a schema of its own; CI provides one.
const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)("migrate (Postgres)", () => {
  const admin = new Pool({ connectionString: databaseUrl });
  let schema: string;
  let pool: Pool;

  const v1: Migration = { version: 1, name: "first", sql: "CREATE TABLE a (id INTEGER PRIMARY KEY)" };
  const v2: Migration = { version: 2, name: "second", sql: "ALTER TABLE a ADD COLUMN note TEXT" };

  beforeEach(async () => {
    schema = `test_${randomUUID().replace(/-/g, "")}`;
    await admin.query(`CREATE SCHEMA ${schema}`);
    pool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema}` });
  });

  afterEach(async () => {
    await pool.end();
    await admin.query(`DROP SCHEMA ${schema} CASCADE`);
  });

  afterAll(async () => {
    await admin.end();
  });

  async function tables(): Promise<string[]> {
    const result = await pool.query<{ table_name: string }>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = $1 ORDER BY table_name",
      [schema]
    );
    return result.rows.map((row) => row.table_name);
  }

  async function applied(): Promise<string[]> {
    const result = await pool.query<{ component: string; version: number }>(
      "SELECT component, version FROM schema_migrations ORDER BY component, version"
    );
    return result.rows.map((row) => `${row.component} ${row.version}`);
  }

  it("creates the tables of an empty database and records version 1", async () => {
    await migrate(pool, "feedback", FEEDBACK_MIGRATIONS);
    await migrate(pool, "interaction_log", INTERACTION_LOG_MIGRATIONS);

    expect(await tables()).toEqual([
      "feedback_issue_selection",
      "feedback_service_snapshot",
      "interaction_log_entry",
      "interaction_log_settings",
      "message_feedback",
      "schema_migrations",
    ]);
    expect(await applied()).toEqual(["feedback 1", "interaction_log 1"]);
  });

  it("records the tables of a database made before migrations, keeping their rows", async () => {
    await pool.query(FEEDBACK_MIGRATIONS[0].sql);
    await pool.query(
      "INSERT INTO message_feedback (id, user_id, thread_id, message_key, message_text, rating) VALUES ('f1', 'u1', 1, 'm1', 'text', 'up')"
    );

    await migrate(pool, "feedback", FEEDBACK_MIGRATIONS);

    expect(await applied()).toEqual(["feedback 1"]);
    expect((await pool.query("SELECT id FROM message_feedback")).rows).toEqual([{ id: "f1" }]);
  });

  it("applies only the migrations the database does not have", async () => {
    await migrate(pool, "feedback", [v1]);
    await pool.query("INSERT INTO a (id) VALUES (1)");

    await migrate(pool, "feedback", [v1, v2]);
    await migrate(pool, "feedback", [v1, v2]);

    expect(await applied()).toEqual(["feedback 1", "feedback 2"]);
    expect((await pool.query("SELECT id, note FROM a")).rows).toEqual([{ id: 1, note: null }]);
  });

  it("applies each migration once when several runs start together", async () => {
    await Promise.all(Array.from({ length: 4 }, () => migrate(pool, "feedback", [v1, v2])));

    expect(await applied()).toEqual(["feedback 1", "feedback 2"]);
  });

  it("leaves the database as it was when a migration fails, and names the migration", async () => {
    const broken: Migration = { version: 2, name: "broken", sql: "CREATE TABLE b (id INTEGER); SELEC 1" };

    await expect(migrate(pool, "feedback", [v1, broken])).rejects.toThrow(
      /^Could not migrate the feedback tables, migration 2 \(broken\) failed: syntax error/
    );
    expect(await tables()).toEqual([]);
  });

  it("leaves a version from a newer release alone", async () => {
    await migrate(pool, "feedback", [v1, v2]);

    await migrate(pool, "feedback", [v1]);

    expect(await applied()).toEqual(["feedback 1", "feedback 2"]);
  });

  it("keeps the components apart", async () => {
    await migrate(pool, "feedback", [v1]);
    await migrate(pool, "interaction_log", [{ version: 1, name: "other", sql: "CREATE TABLE c (id INTEGER)" }]);

    expect(await applied()).toEqual(["feedback 1", "interaction_log 1"]);
    expect(await tables()).toEqual(["a", "c", "schema_migrations"]);
  });
});
