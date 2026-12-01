import { WitcherSetupError } from "../../errors.mjs";
import { connectionErrorMessage, tlsMode } from "./tls.mjs";
import mysql from "mysql2/promise";
import { StandardizedDatabaseConnectionOptions } from "../../models/models.mjs";
import DatabaseServiceInterface from "./databaseServiceInterface.mjs";

type Row = Record<string, unknown>;

// The pool options. No ssl means no TLS (mysql2 does not read TLS settings from the environment).
export function buildPoolOptions(options: StandardizedDatabaseConnectionOptions): mysql.PoolOptions {
  const { host, port, user, password, database, sslCertificate } = options;
  const config: mysql.PoolOptions = { host, port, user, password, database };
  const mode = tlsMode(options);
  if (mode === "verify-ca") {
    config.ssl = { ca: sslCertificate, rejectUnauthorized: true };
  } else if (mode === "verify") {
    config.ssl = { rejectUnauthorized: true };
  }
  return config;
}

export default class Mysql implements DatabaseServiceInterface {
  public pool: mysql.Pool | undefined;
  private ended = false;

  async connect(databaseConnectionOptions: StandardizedDatabaseConnectionOptions): Promise<void> {
    this.pool = mysql.createPool(buildPoolOptions(databaseConnectionOptions));
    this.ended = false;
    // Pools connect lazily: check now, so an unreachable or misconfigured database stops the run before any test
    // unit (exit code 2) instead of failing every database check.
    try {
      await this.pool.query("SELECT 1");
    } catch (e) {
      await this.disconnect();
      throw new WitcherSetupError(connectionErrorMessage(e, databaseConnectionOptions), { cause: e });
    }
  }

  async disconnect(): Promise<void> {
    if (this.pool && !this.ended) {
      this.ended = true;
      await this.pool.end();
    }
  }

  private getPool(): mysql.Pool {
    if (!this.pool) throw new Error("Pool is not initialized");
    return this.pool;
  }

  // Identifiers come from test configs (and may contain variables from API responses), so they are always escaped.
  private prepareTableName(tableName: string, schemaName?: string): string {
    if (schemaName) {
      return `${mysql.escapeId(schemaName)}.${mysql.escapeId(tableName)}`;
    }
    return mysql.escapeId(tableName);
  }

  public async countRows(tableName: string, schemaName?: string): Promise<number> {
    const [rows] = await this.getPool().query<mysql.RowDataPacket[]>(
      `SELECT count(*) AS total FROM ${this.prepareTableName(tableName, schemaName)}`,
    );
    return Number(rows[0].total);
  }

  async countRowsForAllTables(): Promise<{ tableName: string; schemaName?: string; count: number }[]> {
    // Aliased because MySQL 8 returns information_schema column names in upper case. Limited to the connected
    // database: with broad grants, mysql, sys and performance_schema would be counted too.
    const [tables] = await this.getPool().query<mysql.RowDataPacket[]>(
      `SELECT table_name AS tableName, table_schema AS schemaName
         FROM information_schema.tables
        WHERE table_type = 'BASE TABLE' AND table_schema = DATABASE()`,
    );
    const res = [];
    for (const table of tables) {
      res.push({
        tableName: table.tableName,
        schemaName: table.schemaName,
        count: await this.countRows(table.tableName, table.schemaName),
      });
    }
    return res;
  }

  public async getRowsByFilter(
    tableName: string,
    filter?: { [key: string]: unknown },
    schemaName?: string,
  ): Promise<Row[]> {
    let query = `SELECT * FROM ${this.prepareTableName(tableName, schemaName)}`;
    const params: unknown[] = [];
    Object.keys(filter ?? {}).forEach((key, index) => {
      query += `${index === 0 ? " WHERE" : " AND"} ${mysql.escapeId(key)} = ?`;
      params.push(filter?.[key]);
    });
    const [rows] = await this.getPool().query<mysql.RowDataPacket[]>(query, params);
    return rows.map((row) => ({ ...row }));
  }
}
