import pg from "pg";
import Postgres from "./postgres.mjs";
import { StandardizedDatabaseConnectionOptions } from "../../models/models.mjs";
import { FILTER_LOG_ROWS, sharedFilterTests } from "./filterCases.shared.test.mjs";

// Scoped row counts and the filter grammar on PostgreSQL 17. Same service as postgres.integration.test.mts, but a
// database of its own: Jest runs the suites in parallel, and postgres.integration.test.mts counts every table of
// dbname, so a table created or dropped here could fail it.
const server = {
  host: process.env.WITCHER_IT_PG_HOST ?? "localhost",
  port: Number(process.env.WITCHER_IT_PG_PORT ?? 5432),
  user: "user",
  password: "password",
};
const options: StandardizedDatabaseConnectionOptions & { port: number } = {
  dbms: "postgresql",
  ...server,
  database: "witcher_filters",
};

// PostgreSQL has no CREATE DATABASE IF NOT EXISTS. Two runs at once could both try to create it; the loser's
// duplicate_database error (42P04) is fine.
const createDatabase = async () => {
  const client = new pg.Client({ ...server, database: "dbname" });
  await client.connect();
  try {
    const { rowCount } = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [options.database]);
    if (!rowCount) await client.query(`CREATE DATABASE ${options.database}`);
  } catch (e) {
    if ((e as { code?: string }).code !== "42P04") throw e;
  } finally {
    await client.end();
  }
};

describe("Postgres filters", () => {
  let dbService: Postgres;
  let admin: pg.Client;

  beforeAll(async () => {
    await createDatabase();
    admin = new pg.Client(options);
    await admin.connect();
    await admin.query(`
      DROP TABLE IF EXISTS filter_logs;
      CREATE TABLE filter_logs (id bigint PRIMARY KEY, env_id bigint, name text, parent bigint);
      INSERT INTO filter_logs VALUES ${FILTER_LOG_ROWS};
    `);
    dbService = new Postgres();
    await dbService.connect({ ...options });
  });

  afterAll(async () => {
    await admin.query("DROP TABLE IF EXISTS filter_logs;");
    await admin.end();
    await dbService.disconnect();
  });

  const ids = async (filter: Record<string, unknown>) =>
    (await dbService.getRowsByFilter("filter_logs", filter)).map((row) => row.id).sort();

  sharedFilterTests(ids, (filter, limit) => dbService.getRowsByFilter("filter_logs", filter, undefined, limit), [
    // LIKE is case-sensitive on PostgreSQL.
    [{ name: { like: "AutoTest-%" } }, [1, 4]],
    [{ name: { like: "%abc123%" } }, [1]],
  ]);

  test("countRows with and without a filter", async () => {
    expect(await dbService.countRows("filter_logs")).toBe(4);
    expect(await dbService.countRows("filter_logs", undefined, { env_id: 42 })).toBe(2);
    expect(await dbService.countRows("filter_logs", "public", { env_id: 42, name: { like: "%abc123%" } })).toBe(1);
  });

  test("a non-numeric string on a bigint column is a database error", async () => {
    await expect(ids({ env_id: "abc" })).rejects.toThrow(/invalid input syntax for type bigint/);
  });

  test("a column name cannot change the query", async () => {
    await expect(ids({ 'id" = 1 OR 1=1 --': 1 })).rejects.toThrow(/does not exist/);
  });
});
