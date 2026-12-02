import { WitcherSetupError } from "../../errors.mjs";
import { connectionErrorMessage, tlsMode } from "./tls.mjs";
import pg from "pg";
import { StandardizedDatabaseConnectionOptions } from "../../models/models.mjs";
import DatabaseServiceInterface from "./databaseServiceInterface.mjs";
import { buildWhere, Filter } from "./filter.mjs";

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

// The pool configuration. ssl is always set (false too), so PGSSLMODE in the environment cannot change it.
export function buildPoolConfig(options: StandardizedDatabaseConnectionOptions): pg.PoolConfig {
  const { host, port, user, password, database, sslCertificate } = options;
  const mode = tlsMode(options);
  return {
    host,
    port,
    user,
    password,
    database,
    ssl: mode === "verify-ca" ? { ca: sslCertificate } : mode === "verify",
    types: { getTypeParser: getTypeParser as pg.CustomTypesConfig["getTypeParser"] },
  };
}

export default class Postgres implements DatabaseServiceInterface {
  public pool: pg.Pool | undefined;

  async connect(databaseConnectionOptions: StandardizedDatabaseConnectionOptions): Promise<void> {
    this.pool = new pg.Pool(buildPoolConfig(databaseConnectionOptions));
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

  // Identifiers escaped, values as $n parameters.
  private where(filter?: Filter) {
    return buildWhere(filter, pg.escapeIdentifier, (n) => `$${n}`);
  }

  public async countRows(tableName: string, schemaName?: string, filter?: Filter): Promise<number> {
    if (!this.pool) throw new Error("Pool is not initialized");
    const { sql, params } = this.where(filter);
    const result = await this.pool.query(
      `SELECT count(*) as "total" from ${this.prepareTableName(tableName, schemaName)}${sql};`,
      params,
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
    filter?: Filter,
    schemaName?: string,
    limit?: number,
  ): Promise<Row[]> {
    if (!this.pool) throw new Error("Pool is not initialized");
    const { sql, params } = this.where(filter);
    const limitSql = limit === undefined ? "" : ` LIMIT $${params.length + 1}`;
    const result = await this.pool.query<Row>(
      `SELECT * from ${this.prepareTableName(tableName, schemaName)}${sql}${limitSql}`,
      limit === undefined ? params : [...params, limit],
    );
    return result.rows;
  }
}
