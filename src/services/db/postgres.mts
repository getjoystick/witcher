import { errorMessage, WitcherSetupError } from "../../errors.mjs";
import pg from "pg";
import { StandardizedDatabaseConnectionOptions } from "../../models/models.mjs";
import DatabaseServiceInterface from "./databaseServiceInterface.mjs";

type Row = Record<string, unknown>;

// bigint (int8) as a number when it is exact, so assertions compare it with numbers (strict types), as mysql2
// does for BIGINT. Larger values stay strings, and numeric stays a string (as mysql2's DECIMAL): a number could
// lose precision. Per pool, so pg's global parsers are untouched.
const parseBigint = (value: string): number | string => {
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : value;
};
function getTypeParser(oid: number, format?: "text" | "binary") {
  if (oid === pg.types.builtins.INT8 && format !== "binary") {
    return parseBigint;
  }
  return pg.types.getTypeParser(oid, format);
}

export default class Postgres implements DatabaseServiceInterface {
  public pool: pg.Pool | undefined;

  async connect(databaseConnectionOptions: StandardizedDatabaseConnectionOptions): Promise<void> {
    const { host, port, user, password, database, ssl, sslCertificate } = databaseConnectionOptions;
    const config: pg.PoolConfig = { host, port, user, password, database };
    if (sslCertificate) {
      // TLS, verifying the server certificate against the given CA.
      config.ssl = { ca: sslCertificate };
    } else if (ssl) {
      // TLS, verifying the server certificate against the system's trusted CAs.
      config.ssl = true;
    }
    config.types = { getTypeParser: getTypeParser as pg.CustomTypesConfig["getTypeParser"] };
    this.pool = new pg.Pool(config);
    // Pools connect lazily: check now, so an unreachable or misconfigured database stops the run before any test
    // unit (exit code 2) instead of failing every database check.
    try {
      await this.pool.query("SELECT 1");
    } catch (e) {
      await this.disconnect();
      throw new WitcherSetupError(`Could not connect to the database: ${errorMessage(e)}`, {
        cause: e,
      });
    }
  }

  async disconnect(): Promise<void> {
    if (this.pool && !this.pool.ended) {
      await this.pool.end();
    }
  }

  // Identifiers come from test configs (and may contain variables from API responses), so they are always escaped.
  private prepareTableName(tableName: string, schemaName?: string): string {
    if (schemaName) {
      return `${pg.escapeIdentifier(schemaName)}.${pg.escapeIdentifier(tableName)}`;
    }
    return pg.escapeIdentifier(tableName);
  }

  public async countRows(tableName: string, schemaName?: string): Promise<number> {
    if (!this.pool) throw new Error("Pool is not initialized");
    const result = await this.pool.query(
      `SELECT count(*) as "total" from ${this.prepareTableName(tableName, schemaName)};`,
    );

    // count(*) is a bigint, which node-pg returns as a string.
    return Number(result.rows[0].total);
  }

  public async countRowsForAllTables(): Promise<{ tableName: string; schemaName?: string; count: number }[]> {
    if (!this.pool) throw new Error("Pool is not initialized");
    const tablesResult = await this.pool.query(
      `SELECT table_name, table_schema
            FROM information_schema.tables 
            where table_type='BASE TABLE' AND table_schema != 'pg_catalog' AND table_schema != 'information_schema';`,
    );

    const res = [];
    for (const table of tablesResult.rows) {
      const count = await this.countRows(table.table_name, table.table_schema);
      table.count = count;
      res.push({
        tableName: table.table_name,
        schemaName: table.table_schema,
        count: count,
      });
    }
    return res;
  }

  public async getRowsByFilter(
    tableName: string,
    filter?: { [key: string]: unknown },
    schemaName?: string,
  ): Promise<Row[]> {
    if (!this.pool) throw new Error("Pool is not initialized");
    let query = `SELECT * from ${this.prepareTableName(tableName, schemaName)}`;
    const params: unknown[] = [];
    if (filter) {
      Object.keys(filter).forEach((key, index) => {
        if (index == 0) {
          query += ` WHERE ${pg.escapeIdentifier(key)} = $${index + 1}`;
        } else {
          query += ` AND ${pg.escapeIdentifier(key)} = $${index + 1}`;
        }
        params.push(filter[key]);
      });
    }
    const result = await this.pool.query<Row>(query, params);
    return result.rows;
  }
}
