import pg from "pg";
import Postgres from "./postgres.mjs";
import { StandardizedDatabaseConnectionOptions } from "../../models/models.mjs";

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
      INSERT INTO filter_logs VALUES
        (1, 42, 'AutoTest-abc123-one', NULL),
        (2, 42, 'autotest-ABC123-two', 1),
        (3, 7, 'Other', NULL),
        (4, 7, 'AutoTest-zzz999', 3);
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

  test("countRows with and without a filter", async () => {
    expect(await dbService.countRows("filter_logs")).toBe(4);
    expect(await dbService.countRows("filter_logs", undefined, { env_id: 42 })).toBe(2);
    expect(await dbService.countRows("filter_logs", "public", { env_id: 42, name: { like: "%abc123%" } })).toBe(1);
  });

  test("a string and a number select the same rows on a bigint column", async () => {
    expect(await ids({ env_id: "42" })).toEqual([1, 2]);
    expect(await ids({ env_id: 42 })).toEqual([1, 2]);
    expect(await ids({ id: { ">": "2" } })).toEqual([3, 4]);
  });

  test("a non-numeric string on a bigint column is a database error", async () => {
    await expect(ids({ env_id: "abc" })).rejects.toThrow(/invalid input syntax for type bigint/);
  });

  test.each([
    [{ id: { "!=": 1 } }, [2, 3, 4]],
    [{ id: { ">": 2 } }, [3, 4]],
    [{ id: { ">=": 2 } }, [2, 3, 4]],
    [{ id: { "<": 2 } }, [1]],
    [{ id: { "<=": 2 } }, [1, 2]],
    [{ id: { ">": 1, "<": 4 } }, [2, 3]],
    [{ parent: null }, [1, 3]],
    [{ parent: { "!=": null } }, [2, 4]],
    // As in SQL, != does not match NULL: rows 1 and 3 have no parent.
    [{ parent: { "!=": 1 } }, [4]],
    // LIKE is case-sensitive on PostgreSQL.
    [{ name: { like: "AutoTest-%" } }, [1, 4]],
    [{ name: { like: "%abc123%" } }, [1]],
  ])("filter %j selects %j", async (filter, expected) => {
    expect(await ids(filter)).toEqual(expected);
  });

  test("a value cannot change the query", async () => {
    expect(await ids({ name: "x' OR '1'='1" })).toEqual([]);
    expect(await ids({ name: { like: "%' OR '1'='1" } })).toEqual([]);
  });

  test("a column name cannot change the query", async () => {
    await expect(ids({ 'id" = 1 OR 1=1 --': 1 })).rejects.toThrow(/does not exist/);
  });

  test("an unknown operator is rejected before a query is sent", async () => {
    await expect(ids({ name: { ilike: "x" } })).rejects.toThrow('Unknown filter operator "ilike" for column "name"');
  });

  test("captured values keep the driver type: bigint as a number", async () => {
    const [row] = await dbService.getRowsByFilter("filter_logs", { name: "Other" });
    expect(row.id).toBe(3);
  });
});
