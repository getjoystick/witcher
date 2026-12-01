import pg from "pg";
import Postgres from "./postgres.mjs";
import { StandardizedDatabaseConnectionOptions } from "../../models/models.mjs";

// Matches the CI service container; override locally with WITCHER_IT_PG_HOST / WITCHER_IT_PG_PORT.
const options: StandardizedDatabaseConnectionOptions & { port: number } = {
  dbms: "postgresql",
  host: process.env.WITCHER_IT_PG_HOST ?? "localhost",
  port: Number(process.env.WITCHER_IT_PG_PORT ?? 5432),
  database: "dbname",
  user: "user",
  password: "password",
};

describe("Postgres", () => {
  let dbService: Postgres;
  let admin: pg.Client;

  beforeAll(async () => {
    admin = new pg.Client(options);
    await admin.connect();
    await admin.query(`
      DROP SCHEMA IF EXISTS audit CASCADE;
      DROP TABLE IF EXISTS test_table, test_table2, "we""ird", victim;
      CREATE SCHEMA audit;
      CREATE TABLE test_table (id integer PRIMARY KEY, name text NOT NULL);
      CREATE TABLE test_table2 (id integer PRIMARY KEY, name text NOT NULL);
      CREATE TABLE audit.test_table (id integer PRIMARY KEY, name text NOT NULL);
      CREATE TABLE "we""ird" (id integer PRIMARY KEY, "col""q" text);
      CREATE TABLE victim (id integer);
    `);
    dbService = new Postgres();
    await dbService.connect({ ...options });
  });

  afterAll(async () => {
    await admin.query(
      `DROP SCHEMA IF EXISTS audit CASCADE; DROP TABLE IF EXISTS test_table, test_table2, "we""ird", victim;`,
    );
    await admin.end();
    await dbService.disconnect();
  });

  beforeEach(async () => {
    await admin.query(
      `DELETE FROM test_table; DELETE FROM test_table2; DELETE FROM audit.test_table; DELETE FROM "we""ird";`,
    );
  });

  // With strict-type assertions, bigint columns come back as numbers (when exact), like mysql2's BIGINT; numeric
  // stays a string, like mysql2's DECIMAL, because a number could lose precision.
  test("returns bigint as a number when exact, numeric as a string", async () => {
    await admin.query(`DROP TABLE IF EXISTS typed; CREATE TABLE typed (id integer, big bigint, huge bigint, amount numeric);
      INSERT INTO typed VALUES (1, 42, 9007199254740993, 12.50);`);
    try {
      const rows = await dbService.getRowsByFilter("typed", { id: 1 });
      expect(rows[0].big).toBe(42);
      expect(rows[0].huge).toBe("9007199254740993");
      expect(rows[0].amount).toBe("12.50");
    } finally {
      await admin.query("DROP TABLE IF EXISTS typed;");
    }
  });

  test("getRowsByFilter", async () => {
    expect(await dbService.getRowsByFilter("test_table")).toEqual([]);
    await admin.query(`INSERT INTO test_table (id, name) VALUES (1, 'test'), (2, 'test2'), (3, 'test3')`);
    expect(await dbService.getRowsByFilter("test_table")).toEqual([
      { id: 1, name: "test" },
      { id: 2, name: "test2" },
      { id: 3, name: "test3" },
    ]);
    expect(await dbService.getRowsByFilter("test_table", { id: 1 })).toEqual([{ id: 1, name: "test" }]);
    expect(await dbService.getRowsByFilter("test_table", { id: 2, name: "test2" })).toEqual([{ id: 2, name: "test2" }]);
    expect(await dbService.getRowsByFilter("test_table", { name: "test4" })).toEqual([]);
  });

  test("getRowsByFilter with a schema", async () => {
    await admin.query(`INSERT INTO audit.test_table (id, name) VALUES (7, 'audited')`);
    expect(await dbService.getRowsByFilter("test_table", undefined, "audit")).toEqual([{ id: 7, name: "audited" }]);
    expect(await dbService.getRowsByFilter("test_table")).toEqual([]);
  });

  test("countRows returns a number", async () => {
    expect(await dbService.countRows("test_table")).toBe(0);
    await admin.query(`INSERT INTO test_table (id, name) VALUES (1, 'a'), (2, 'b')`);
    expect(await dbService.countRows("test_table")).toBe(2);
    await admin.query(`INSERT INTO audit.test_table (id, name) VALUES (1, 'a')`);
    expect(await dbService.countRows("test_table", "audit")).toBe(1);
  });

  test("countRowsForAllTables covers every schema and returns numbers", async () => {
    await admin.query(`INSERT INTO test_table (id, name) VALUES (1, 'a'), (2, 'b'), (3, 'c')`);
    await admin.query(`INSERT INTO audit.test_table (id, name) VALUES (1, 'a')`);
    const counts = await dbService.countRowsForAllTables();
    const ours = ["test_table", "test_table2", "victim", 'we"ird'];
    const sorted = counts
      .filter((t) => ours.includes(t.tableName))
      .sort((a, b) => `${a.schemaName}.${a.tableName}`.localeCompare(`${b.schemaName}.${b.tableName}`));
    expect(sorted).toEqual([
      { schemaName: "audit", tableName: "test_table", count: 1 },
      { schemaName: "public", tableName: "test_table", count: 3 },
      { schemaName: "public", tableName: "test_table2", count: 0 },
      { schemaName: "public", tableName: "victim", count: 0 },
      { schemaName: "public", tableName: 'we"ird', count: 0 },
    ]);
  });

  // S5: table, schema and column names were wrapped in quotes but not escaped.
  test("quotes table and column names that contain a double quote", async () => {
    await admin.query(`INSERT INTO "we""ird" (id, "col""q") VALUES (1, 'x')`);
    expect(await dbService.countRows('we"ird')).toBe(1);
    expect(await dbService.getRowsByFilter('we"ird', { 'col"q': "x" })).toEqual([{ id: 1, 'col"q': "x" }]);
  });

  test("a table name cannot inject SQL", async () => {
    await expect(dbService.countRows('test_table"; DROP TABLE victim; --')).rejects.toThrow(/does not exist/);
    const victim = await admin.query(`SELECT to_regclass('public.victim') AS t`);
    expect(victim.rows[0].t).toBe("victim");
  });

  test("a filter column name cannot inject SQL", async () => {
    await expect(dbService.getRowsByFilter("test_table", { 'id" = 1; DROP TABLE victim; --': 1 })).rejects.toThrow(
      /does not exist/,
    );
    const victim = await admin.query(`SELECT to_regclass('public.victim') AS t`);
    expect(victim.rows[0].t).toBe("victim");
  });

  // S6: connect() assigned config.ssl on the caller's object.
  test("connect does not modify the options it is given", async () => {
    const given = { ...options, sslCertificate: "dummy-ca" };
    const copy = JSON.stringify(given);
    const other = new Postgres();
    // The dummy CA cannot verify the server, so connect() now rejects; the options must be untouched either way.
    await other.connect(given).catch(() => undefined);
    await other.disconnect();
    expect(JSON.stringify(given)).toBe(copy);
  });
});

// B7: the pool was never closed, so the CLI waited for pg's idle timeout before exiting.
describe("Postgres.disconnect", () => {
  test("ends the pool so no connections are left open", async () => {
    const db = new Postgres();
    await db.connect({ ...options });
    await db.countRows("pg_class", "pg_catalog");
    expect(db.pool?.totalCount).toBe(1);
    await db.disconnect();
    expect(db.pool?.ended).toBe(true);
    expect(db.pool?.totalCount).toBe(0);
  });

  test("is safe to call before connect", async () => {
    await expect(new Postgres().disconnect()).resolves.toBeUndefined();
  });
});
