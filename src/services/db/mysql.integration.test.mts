import fs from "node:fs";
import mysql from "mysql2/promise";
import Mysql from "./mysql.mjs";
import { StandardizedDatabaseConnectionOptions } from "../../models/models.mjs";

// MySQL 8+ authenticates with caching_sha2_password, which needs TLS (or a cached login) to send the password.
// Set WITCHER_IT_MYSQL_TLS_CA to the CA that signed the server certificate to connect over TLS, as CI does.
const caPath = process.env.WITCHER_IT_MYSQL_TLS_CA;
const ca = caPath ? fs.readFileSync(caPath).toString() : undefined;

// Matches CI; override locally with WITCHER_IT_MYSQL_PORT.
const options: StandardizedDatabaseConnectionOptions & { port: number } = {
  dbms: "mysql",
  host: "localhost",
  port: Number(process.env.WITCHER_IT_MYSQL_PORT ?? 3306),
  database: "dbname",
  user: "user",
  password: "password",
  ...(ca ? { sslCertificate: ca } : {}),
};
// root sees every schema (mysql, sys, performance_schema, ...), which is what broad grants look like.
const rootOptions = { ...options, user: "root" };

describe("Mysql", () => {
  let dbService: Mysql;
  let admin: mysql.Connection;

  beforeAll(async () => {
    const { host, port, database, password } = rootOptions;
    admin = await mysql.createConnection({
      host,
      port,
      database,
      password,
      user: "root",
      multipleStatements: true,
      ...(ca ? { ssl: { ca } } : {}),
    });
    await admin.query(`
      DROP TABLE IF EXISTS test_table, test_table2, test_table3, \`we\`\`ird\`;
      CREATE TABLE test_table (id INT NOT NULL AUTO_INCREMENT, name VARCHAR(255) NOT NULL, PRIMARY KEY (id));
      CREATE TABLE test_table2 (id INT NOT NULL AUTO_INCREMENT, name VARCHAR(255) NOT NULL, PRIMARY KEY (id));
      CREATE TABLE test_table3 (id INT NOT NULL AUTO_INCREMENT, name VARCHAR(255) NOT NULL, PRIMARY KEY (id));
      CREATE TABLE \`we\`\`ird\` (id INT NOT NULL, \`col\`\`q\` VARCHAR(10), PRIMARY KEY (id));
    `);
    dbService = new Mysql();
    await dbService.connect({ ...options });
  });

  afterAll(async () => {
    await admin.query(`DROP TABLE IF EXISTS test_table, test_table2, test_table3, \`we\`\`ird\``);
    await admin.end();
    await dbService.disconnect();
  });

  beforeEach(async () => {
    await admin.query(
      `DELETE FROM test_table; DELETE FROM test_table2; DELETE FROM test_table3; DELETE FROM \`we\`\`ird\`;`,
    );
  });

  test("countRows", async () => {
    expect(await dbService.countRows("test_table")).toEqual(0);
    await admin.query(`INSERT INTO test_table (name) VALUES ('test')`);
    expect(await dbService.countRows("test_table")).toEqual(1);
    await admin.query(`INSERT INTO test_table (name) VALUES ('test2')`);
    expect(await dbService.countRows("test_table")).toEqual(2);
    expect(await dbService.countRows("test_table", "dbname")).toEqual(2);
  });

  test("getRowsByFilter", async () => {
    expect(await dbService.getRowsByFilter("test_table")).toEqual([]);
    await admin.query(`INSERT INTO test_table (id,name) VALUES (1,'test'), (2,'test2'), (3,'test3')`);
    expect(await dbService.getRowsByFilter("test_table")).toEqual([
      { id: 1, name: "test" },
      { id: 2, name: "test2" },
      { id: 3, name: "test3" },
    ]);
    expect(await dbService.getRowsByFilter("test_table", { id: 1 })).toEqual([{ id: 1, name: "test" }]);
    expect(await dbService.getRowsByFilter("test_table", { name: "test" })).toEqual([{ id: 1, name: "test" }]);
    expect(await dbService.getRowsByFilter("test_table", { name: "test4" })).toEqual([]);
  });

  test("countRowsForAllTables", async () => {
    const sorted = async () =>
      (await dbService.countRowsForAllTables()).sort((a, b) => a.tableName.localeCompare(b.tableName));
    expect(await sorted()).toEqual([
      { count: 0, schemaName: "dbname", tableName: "test_table" },
      { count: 0, schemaName: "dbname", tableName: "test_table2" },
      { count: 0, schemaName: "dbname", tableName: "test_table3" },
      { count: 0, schemaName: "dbname", tableName: "we`ird" },
    ]);
    await admin.query(`INSERT INTO test_table (id,name) VALUES (1,'test'), (2,'test2'), (3,'test3')`);
    await admin.query(`INSERT INTO test_table2 (id,name) VALUES (1,'test1')`);
    expect(await sorted()).toEqual([
      { count: 3, schemaName: "dbname", tableName: "test_table" },
      { count: 1, schemaName: "dbname", tableName: "test_table2" },
      { count: 0, schemaName: "dbname", tableName: "test_table3" },
      { count: 0, schemaName: "dbname", tableName: "we`ird" },
    ]);
  });

  // With broad grants, information_schema lists mysql, sys and performance_schema too; their counts change
  // on their own, which made tablesHaveNoUnexpectedRowCountChanges fail at random.
  test("countRowsForAllTables only covers the connected database", async () => {
    const rootDb = new Mysql();
    await rootDb.connect({ ...rootOptions });
    try {
      const schemas = new Set((await rootDb.countRowsForAllTables()).map((t) => t.schemaName));
      expect([...schemas]).toEqual(["dbname"]);
    } finally {
      await rootDb.disconnect();
    }
  });

  // S5: identifiers were wrapped in backticks but not escaped.
  test("quotes table and column names that contain a backtick", async () => {
    await admin.query("INSERT INTO `we``ird` (id, `col``q`) VALUES (1, 'x')");
    expect(await dbService.countRows("we`ird")).toBe(1);
    expect(await dbService.getRowsByFilter("we`ird", { "col`q": "x" })).toEqual([{ id: 1, "col`q": "x" }]);
  });

  test("a table name cannot change the query", async () => {
    await admin.query(`INSERT INTO test_table (name) VALUES ('a'), ('b')`);
    // Unescaped, this became: ... from `test_table` WHERE 1=0 -- ` and returned 0.
    await expect(dbService.countRows("test_table` WHERE 1=0 -- ")).rejects.toThrow(
      /doesn't exist|Incorrect table name/,
    );
  });

  test("a filter column name cannot change the query", async () => {
    await admin.query(`INSERT INTO test_table (id, name) VALUES (1, 'a'), (2, 'b')`);
    // Unescaped, this became: WHERE `id` = 1 OR 1=1 -- ` = ? and returned every row.
    await expect(dbService.getRowsByFilter("test_table", { "id` = 1 OR 1=1 -- ": 1 })).rejects.toThrow(
      /Unknown column/,
    );
  });

  test("connect does not modify the options it is given", async () => {
    const given = { ...options };
    const copy = JSON.stringify(given);
    const other = new Mysql();
    await other.connect(given);
    await other.disconnect();
    expect(JSON.stringify(given)).toBe(copy);
  });
});

describe("Mysql.disconnect", () => {
  test("is safe to call before connect", async () => {
    await expect(new Mysql().disconnect()).resolves.toBeUndefined();
  });

  test("is safe to call twice", async () => {
    const db = new Mysql();
    await db.connect({ ...options });
    await db.countRows("TABLES", "information_schema");
    await db.disconnect();
    await expect(db.disconnect()).resolves.toBeUndefined();
  });
});

const describeTls = ca ? describe : describe.skip;

describeTls("Mysql TLS", () => {
  const usesTls = async (extra: Partial<StandardizedDatabaseConnectionOptions>): Promise<boolean> => {
    const db = new Mysql();
    await db.connect({ ...options, sslCertificate: undefined, ...extra });
    try {
      const [rows] = await db.pool!.query<mysql.RowDataPacket[]>("SHOW SESSION STATUS LIKE 'Ssl_cipher'");
      return rows[0].Value !== "";
    } finally {
      await db.disconnect();
    }
  };

  test("connects with TLS when sslCertificate is set", async () => {
    expect(await usesTls({ sslCertificate: ca })).toBe(true);
  });

  // S6: ssl: true requires TLS and verifies the server certificate against the system's trusted CAs.
  test("with ssl: true, refuses a server whose certificate is not trusted", async () => {
    await expect(usesTls({ ssl: true })).rejects.toThrow(/self[- ]signed certificate|unable to verify/i);
  });

  test("with ssl: true and sslCertificate, connects with TLS using that CA", async () => {
    expect(await usesTls({ ssl: true, sslCertificate: ca })).toBe(true);
  });
});
