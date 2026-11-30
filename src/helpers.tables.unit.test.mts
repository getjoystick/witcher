import { jest } from "@jest/globals";
import { checkTables } from "./helpers.mjs";
import DatabaseServiceInterface from "./services/db/databaseServiceInterface.mjs";
import { TableToCheck } from "./models/models.mjs";

type Row = Record<string, unknown>;

// In-memory stand-in for a database: table name -> rows. Records which tables were queried.
class FakeDb implements DatabaseServiceInterface {
  public queried: string[] = [];
  constructor(private tables: Record<string, Row[]>) {}
  async connect(): Promise<void> {}
  async disconnect(): Promise<void> {}
  async countRows(tableName: string): Promise<number> {
    return (this.tables[tableName] ?? []).length;
  }
  async getRowsByFilter(tableName: string, filter?: { [key: string]: unknown }): Promise<Row[]> {
    this.queried.push(tableName);
    return (this.tables[tableName] ?? []).filter((row) =>
      Object.entries(filter ?? {}).every(([key, value]) => row[key] === value),
    );
  }
  async countRowsForAllTables() {
    return Object.keys(this.tables).map((tableName) => ({ tableName, count: this.tables[tableName].length }));
  }
}

describe("checkTables", () => {
  beforeEach(() => {
    jest.spyOn(console, "info").mockImplementation(() => {});
    jest.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  const widgets = [{ id: 1, name: "a" }];

  // Existing correct behaviour.
  it("passes when expectedRowCountChange matches", async () => {
    const db = new FakeDb({ widgets: [...widgets, { id: 2, name: "b" }] });
    const tables: TableToCheck[] = [{ tableName: "widgets", expectedRowCountChange: 1 }];
    expect(await checkTables(tables, [{ tableName: "widgets", count: 1 }], db)).toBe(true);
  });

  it("fails when expectedRowCountChange does not match", async () => {
    const db = new FakeDb({ widgets });
    const tables: TableToCheck[] = [{ tableName: "widgets", expectedRowCountChange: 1 }];
    expect(await checkTables(tables, [{ tableName: "widgets", count: 1 }], db)).toBe(false);
  });

  it("with tablesHaveNoUnexpectedRowCountChanges, fails when an unlisted table changed", async () => {
    const db = new FakeDb({ widgets, audit: [{ id: 9 }] });
    const countsBefore = [
      { tableName: "widgets", count: 1 },
      { tableName: "audit", count: 0 },
    ];
    expect(await checkTables(undefined, countsBefore, db)).toBe(false);
  });

  // B6: rowChecks only ran for tables that also had expectedRowCountChange.
  it("runs rowChecks for a table that has no expectedRowCountChange, and fails on a mismatch", async () => {
    const db = new FakeDb({ widgets });
    const tables: TableToCheck[] = [{ tableName: "widgets", rowChecks: [{ columnChecks: { name: "value = 'b'" } }] }];
    expect(await checkTables(tables, [], db)).toBe(false);
    expect(db.queried).toEqual(["widgets"]);
  });

  it("runs rowChecks for a table that has no expectedRowCountChange, and passes on a match", async () => {
    const db = new FakeDb({ widgets });
    const tables: TableToCheck[] = [{ tableName: "widgets", rowChecks: [{ columnChecks: { name: "value = 'a'" } }] }];
    expect(await checkTables(tables, [], db)).toBe(true);
    expect(db.queried).toEqual(["widgets"]);
  });

  it("runs both the count delta and the rowChecks when a table has both", async () => {
    const db = new FakeDb({ widgets });
    const tables: TableToCheck[] = [
      {
        tableName: "widgets",
        expectedRowCountChange: 0,
        rowChecks: [{ queryFilter: { id: 1 }, columnChecks: { name: "value = 'b'" } }],
      },
    ];
    expect(await checkTables(tables, [{ tableName: "widgets", count: 1 }], db)).toBe(false);
    expect(db.queried).toEqual(["widgets"]);
  });
});
