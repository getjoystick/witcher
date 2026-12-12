import { StandardizedDatabaseConnectionOptions } from "../../models/models.mjs";
import { Filter } from "./filter.mjs";

export default interface DatabaseServiceInterface {
  connect(databaseConnectionOptions: StandardizedDatabaseConnectionOptions): Promise<void>;
  // Closes all connections so the process can exit. Safe to call more than once, or before connect.
  disconnect(): Promise<void>;
  // The number of rows, or of the rows that match the filter (see filter.mts).
  countRows(tableName: string, schemaName?: string, filter?: Filter): Promise<number>;
  // The rows that match the filter; with limit, at most that many (in no particular order).
  getRowsByFilter(
    tableName: string,
    filter?: Filter,
    schemaName?: string,
    limit?: number,
  ): Promise<Record<string, unknown>[]>;
  countRowsForAllTables(): Promise<{ tableName: string; schemaName?: string; count: number }[]>;
}
