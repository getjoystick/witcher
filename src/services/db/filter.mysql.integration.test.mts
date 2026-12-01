import fs from "node:fs";
import mysql from "mysql2/promise";
import Mysql from "./mysql.mjs";
import { StandardizedDatabaseConnectionOptions } from "../../models/models.mjs";

// Scoped row counts and the filter grammar on MySQL 8.4. Connection as in mysql.integration.test.mts, but in a
// database of its own: Jest runs the suites in parallel, and mysql.integration.test.mts counts every table of dbname.
const caPath = process.env.WITCHER_IT_MYSQL_TLS_CA;
const ca = caPath ? fs.readFileSync(caPath).toString() : undefined;

const options: StandardizedDatabaseConnectionOptions & { port: number } = {
  dbms: "mysql",
  host: "localhost",
  port: Number(process.env.WITCHER_IT_MYSQL_PORT ?? 3306),
  database: "witcher_filters",
  user: "root",
  password: "password",
  ...(ca ? { sslCertificate: ca } : {}),
};

describe("Mysql filters", () => {
  let dbService: Mysql;
  let admin: mysql.Connection;

  beforeAll(async () => {
    const { host, port, password } = options;
    admin = await mysql.createConnection({
      host,
      port,
      password,
      user: "root",
      multipleStatements: true,
      ...(ca ? { ssl: { ca } } : {}),
    });
    await admin.query(`
      CREATE DATABASE IF NOT EXISTS witcher_filters;
      USE witcher_filters;
      DROP TABLE IF EXISTS filter_logs;
      CREATE TABLE filter_logs (id BIGINT PRIMARY KEY, env_id BIGINT, name VARCHAR(64), parent BIGINT);
      INSERT INTO filter_logs VALUES
        (1, 42, 'AutoTest-abc123-one', NULL),
        (2, 42, 'autotest-ABC123-two', 1),
        (3, 7, 'Other', NULL),
        (4, 7, 'AutoTest-zzz999', 3);
    `);
    dbService = new Mysql();
    await dbService.connect({ ...options });
  });

  afterAll(async () => {
    await admin.query("DROP DATABASE IF EXISTS witcher_filters");
    await admin.end();
    await dbService.disconnect();
  });

  const ids = async (filter: Record<string, unknown>) =>
    (await dbService.getRowsByFilter("filter_logs", filter)).map((row) => row.id).sort();

  test("countRows with and without a filter", async () => {
    expect(await dbService.countRows("filter_logs")).toBe(4);
    expect(await dbService.countRows("filter_logs", undefined, { env_id: 42 })).toBe(2);
    expect(await dbService.countRows("filter_logs", undefined, { env_id: 42, name: { like: "%abc123%" } })).toBe(2);
    expect(await dbService.countRows("filter_logs", "witcher_filters", { env_id: 7 })).toBe(2);
  });

  test("a string and a number select the same rows on a bigint column", async () => {
    expect(await ids({ env_id: "42" })).toEqual([1, 2]);
    expect(await ids({ env_id: 42 })).toEqual([1, 2]);
    expect(await ids({ id: { ">": "2" } })).toEqual([3, 4]);
  });

  // MySQL converts the text column to a number: 'Other' and the 'AutoTest-...' names are all 0.
  test("a number against a text column matches more rows than expected", async () => {
    expect(await ids({ name: 0 })).toEqual([1, 2, 3, 4]);
    expect(await ids({ name: "0" })).toEqual([]);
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
    // LIKE follows the collation: case-insensitive with the default utf8mb4_0900_ai_ci.
    [{ name: { like: "AutoTest-%" } }, [1, 2, 4]],
    [{ name: { like: "%abc123%" } }, [1, 2]],
  ])("filter %j selects %j", async (filter, expected) => {
    expect(await ids(filter)).toEqual(expected);
  });

  test("a value cannot change the query", async () => {
    expect(await ids({ name: "x' OR '1'='1" })).toEqual([]);
    expect(await ids({ name: { like: "%' OR '1'='1" } })).toEqual([]);
  });

  test("a column name cannot change the query", async () => {
    await expect(ids({ "id` = 1 OR 1=1 -- ": 1 })).rejects.toThrow(/Unknown column/);
  });

  test("captured values keep the driver type: BIGINT as a number", async () => {
    const [row] = await dbService.getRowsByFilter("filter_logs", { name: "Other" });
    expect(row.id).toBe(3);
  });
});
