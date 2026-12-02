import { jest } from "@jest/globals";
import { checkTables, countRowsBefore, CountsBefore } from "./helpers.mjs";
import DatabaseServiceInterface from "./services/db/databaseServiceInterface.mjs";
import { TableToCheck } from "./models/models.mjs";
import { Filter } from "./services/db/filter.mjs";
import { startRecording, stopRecording } from "./output/testOutput.mjs";

type Row = Record<string, unknown>;

// Enough of the filter grammar for these tests: scalars (=), null (IS NULL) and ">".
const matches = (row: Row, filter: Filter | undefined) =>
  Object.entries(filter ?? {}).every(([key, condition]) => {
    if (condition !== null && typeof condition === "object") {
      return Object.entries(condition).every(([operator, operand]) => {
        if (operator !== ">") throw new Error(`FakeDb: unsupported operator ${operator}`);
        return (row[key] as number) > (operand as number);
      });
    }
    return condition === null ? row[key] === null || row[key] === undefined : row[key] === condition;
  });

// In-memory stand-in for a database: table name -> rows. Records which tables were queried.
class FakeDb implements DatabaseServiceInterface {
  public queried: string[] = [];
  public counted: { tableName: string; filter?: Filter }[] = [];
  constructor(public tables: Record<string, Row[]>) {}
  async connect(): Promise<void> {}
  async disconnect(): Promise<void> {}
  async countRows(tableName: string, _schemaName?: string, filter?: Filter): Promise<number> {
    this.counted.push({ tableName, filter });
    if (filter && "missing" in filter) throw new Error('column "missing" does not exist');
    return (this.tables[tableName] ?? []).filter((row) => matches(row, filter)).length;
  }
  async getRowsByFilter(tableName: string, filter?: Filter): Promise<Row[]> {
    this.queried.push(tableName);
    return (this.tables[tableName] ?? []).filter((row) => matches(row, filter));
  }
  async countRowsForAllTables() {
    return Object.keys(this.tables).map((tableName) => ({ tableName, count: this.tables[tableName].length }));
  }
}

const listed = (...counts: (number | undefined)[]): CountsBefore => ({ listed: counts, others: [] });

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
    expect(await checkTables(tables, listed(1), db)).toBe(true);
  });

  it("fails when expectedRowCountChange does not match", async () => {
    const db = new FakeDb({ widgets });
    const tables: TableToCheck[] = [{ tableName: "widgets", expectedRowCountChange: 1 }];
    expect(await checkTables(tables, listed(1), db)).toBe(false);
  });

  it("with tablesHaveNoUnexpectedRowCountChanges, fails when an unlisted table changed", async () => {
    const db = new FakeDb({ widgets, audit: [{ id: 9 }] });
    const countsBefore: CountsBefore = {
      listed: [],
      others: [
        { tableName: "widgets", count: 1 },
        { tableName: "audit", count: 0 },
      ],
    };
    expect(await checkTables(undefined, countsBefore, db)).toBe(false);
  });

  it("fails when no count was recorded before the request", async () => {
    const db = new FakeDb({ widgets });
    expect(await checkTables([{ tableName: "widgets", expectedRowCountChange: 0 }], listed(), db)).toBe(false);
  });

  // B6: rowChecks only ran for tables that also had expectedRowCountChange.
  it("runs rowChecks for a table that has no expectedRowCountChange, and fails on a mismatch", async () => {
    const db = new FakeDb({ widgets });
    const tables: TableToCheck[] = [{ tableName: "widgets", rowChecks: [{ columnChecks: { name: "value = 'b'" } }] }];
    expect(await checkTables(tables, listed(), db)).toBe(false);
    expect(db.queried).toEqual(["widgets"]);
  });

  it("runs rowChecks for a table that has no expectedRowCountChange, and passes on a match", async () => {
    const db = new FakeDb({ widgets });
    const tables: TableToCheck[] = [{ tableName: "widgets", rowChecks: [{ columnChecks: { name: "value = 'a'" } }] }];
    expect(await checkTables(tables, listed(), db)).toBe(true);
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
    expect(await checkTables(tables, listed(1), db)).toBe(false);
    expect(db.queried).toEqual(["widgets"]);
  });
});

describe("scoped row counts (countFilter)", () => {
  let info: jest.SpiedFunction<typeof console.info>;
  beforeEach(() => {
    info = jest.spyOn(console, "info").mockImplementation(() => {});
    jest.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  const logs = (env: number) => ({ EnvironmentId: env, Action: "publish" });

  it("ignores rows that other writers add outside the filter", async () => {
    const db = new FakeDb({ ActionLogs: [logs(1), logs(2)] });
    const tables: TableToCheck[] = [
      { tableName: "ActionLogs", countFilter: { EnvironmentId: 1 }, expectedRowCountChange: 1 },
    ];
    const before = await countRowsBefore({ tablesToCheck: tables }, db);
    expect(before.listed).toEqual([1]);
    // This test unit's row, and two rows from someone else.
    db.tables.ActionLogs.push(logs(1), logs(2), logs(3));
    expect(await checkTables(tables, before, db)).toBe(true);
    expect(info).toHaveBeenCalledWith(`🗄️  Table 'ActionLogs' with filter '{"EnvironmentId":1}': Before: 1 After: 2`);
    expect(info).toHaveBeenCalledWith(
      `🗄️  ✅ Table 'ActionLogs' with filter '{"EnvironmentId":1}': row count changed by 1 as expected.`,
    );
  });

  it("fails with the filter in the message", async () => {
    const db = new FakeDb({ ActionLogs: [logs(1)] });
    const tables: TableToCheck[] = [
      { tableName: "ActionLogs", countFilter: { EnvironmentId: 1 }, expectedRowCountChange: 1 },
    ];
    const before = await countRowsBefore({ tablesToCheck: tables }, db);
    db.tables.ActionLogs.push(logs(1), logs(1));
    startRecording();
    expect(await checkTables(tables, before, db)).toBe(false);
    expect(stopRecording()).toEqual([
      `Table 'ActionLogs' with filter '{"EnvironmentId":1}': row count did not change by 1 as expected. Actual change: 2`,
    ]);
  });

  it("counts the same table twice with different filters", async () => {
    const db = new FakeDb({ ActionLogs: [logs(1), logs(2), logs(2)] });
    const tables: TableToCheck[] = [
      { tableName: "ActionLogs", countFilter: { EnvironmentId: 1 }, expectedRowCountChange: 1 },
      { tableName: "ActionLogs", countFilter: { EnvironmentId: 2 }, expectedRowCountChange: 0 },
    ];
    const before = await countRowsBefore({ tablesToCheck: tables }, db);
    expect(before.listed).toEqual([1, 2]);
    db.tables.ActionLogs.push(logs(1));
    expect(await checkTables(tables, before, db)).toBe(true);
  });

  it("supports operators", async () => {
    const db = new FakeDb({ ActionLogs: [{ Id: 1 }, { Id: 2 }] });
    const tables: TableToCheck[] = [
      { tableName: "ActionLogs", countFilter: { Id: { ">": 1 } }, expectedRowCountChange: 1 },
    ];
    const before = await countRowsBefore({ tablesToCheck: tables }, db);
    expect(before.listed).toEqual([1]);
    db.tables.ActionLogs.push({ Id: 3 });
    expect(await checkTables(tables, before, db)).toBe(true);
  });

  it("without a filter, still counts the whole table", async () => {
    const db = new FakeDb({ ActionLogs: [logs(1), logs(2)] });
    const tables: TableToCheck[] = [{ tableName: "ActionLogs", expectedRowCountChange: 1 }];
    const before = await countRowsBefore({ tablesToCheck: tables }, db);
    expect(before.listed).toEqual([2]);
    expect(db.counted).toEqual([{ tableName: "ActionLogs", filter: undefined }]);
    db.tables.ActionLogs.push(logs(2));
    expect(await checkTables(tables, before, db)).toBe(true);
    expect(info).toHaveBeenCalledWith(`🗄️  Table 'ActionLogs': Before: 2 After: 3`);
  });

  it("does not count tables that have no expectedRowCountChange", async () => {
    const db = new FakeDb({ widgets: [] });
    const before = await countRowsBefore(
      { tablesToCheck: [{ tableName: "widgets", rowChecks: [{ rowCountAssertion: "value = 0" }] }] },
      db,
    );
    expect(before).toEqual({ listed: [undefined], others: [] });
    expect(db.counted).toEqual([]);
  });

  it("with tablesHaveNoUnexpectedRowCountChanges, a listed table uses its scoped count, and the others the whole table", async () => {
    const db = new FakeDb({ ActionLogs: [logs(1), logs(2)], Users: [{ id: 1 }] });
    const validation = {
      tablesHaveNoUnexpectedRowCountChanges: true,
      tablesToCheck: [{ tableName: "ActionLogs", countFilter: { EnvironmentId: 1 }, expectedRowCountChange: 1 }],
    };
    const before = await countRowsBefore(validation, db);
    expect(before.listed).toEqual([1]);
    expect(before.others).toEqual([
      { tableName: "ActionLogs", count: 2 },
      { tableName: "Users", count: 1 },
    ]);
    // Another writer adds to ActionLogs outside the filter: the scoped check still passes.
    db.tables.ActionLogs.push(logs(1), logs(2));
    expect(await checkTables(validation.tablesToCheck, before, db)).toBe(true);
    // An unlisted table changes: that fails, as before.
    db.tables.Users.push({ id: 2 });
    expect(await checkTables(validation.tablesToCheck, before, db)).toBe(false);
  });

  it("says which table and filter could not be counted before the request", async () => {
    const db = new FakeDb({ ActionLogs: [] });
    await expect(
      countRowsBefore(
        { tablesToCheck: [{ tableName: "ActionLogs", countFilter: { missing: 1 }, expectedRowCountChange: 1 }] },
        db,
      ),
    ).rejects.toThrow(
      `Table 'ActionLogs' with filter '{"missing":1}': could not count the rows before the request: column "missing" does not exist`,
    );
  });

  it("fails, and says why, when the rows cannot be counted after the request", async () => {
    const db = new FakeDb({ ActionLogs: [] });
    startRecording();
    const tables: TableToCheck[] = [
      { tableName: "ActionLogs", countFilter: { missing: 1 }, expectedRowCountChange: 1 },
    ];
    expect(await checkTables(tables, listed(0), db)).toBe(false);
    expect(stopRecording()).toEqual([
      `Table 'ActionLogs' with filter '{"missing":1}': could not count the rows after the request: column "missing" does not exist`,
    ]);
  });
});
