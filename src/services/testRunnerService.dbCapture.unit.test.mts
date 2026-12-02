import http from "node:http";
import util from "node:util";
import { AddressInfo } from "node:net";
import { jest } from "@jest/globals";
import TestRunnerService from "./testRunnerService.mjs";
import DatabaseServiceInterface from "./db/databaseServiceInterface.mjs";
import { Filter } from "./db/filter.mjs";
import { TestConfig } from "../models/models.mjs";
import { startRecording, stopRecording } from "../output/testOutput.mjs";
import { clearSecrets, installConsoleRedaction } from "../redaction.mjs";

type Row = Record<string, unknown>;

// /create answers { contentId: "abc" } with the request's ?name=; /fail answers 500.
let server: http.Server;
let root: string;
const requestedUrls: string[] = [];

beforeAll(async () => {
  server = http.createServer((req, res) => {
    requestedUrls.push(req.url ?? "");
    res.statusCode = req.url?.startsWith("/fail") ? 500 : 200;
    res.setHeader("Content-Type", "application/json");
    // /secret (and /fail-secret) answer a body whose field name says where the secret is.
    const body = req.url?.includes("secret")
      ? { field: "token", token: "resp-secret-value-987", decoy: "field" }
      : { contentId: "abc" };
    if (req.url?.includes("secret")) res.setHeader("x-nonce", "hdr-secret-value-555");
    res.end(JSON.stringify(body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  root = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

// Equality only: enough for these tests. Records each query.
class FakeDb implements DatabaseServiceInterface {
  public queries: { tableName: string; filter?: Filter; schemaName?: string; limit?: number }[] = [];
  constructor(public tables: Record<string, Row[]>) {}
  async connect(): Promise<void> {}
  async disconnect(): Promise<void> {}
  private select(tableName: string, filter?: Filter) {
    return (this.tables[tableName] ?? []).filter((row) =>
      Object.entries(filter ?? {}).every(([key, value]) => row[key] === value),
    );
  }
  async countRows(tableName: string, _schemaName?: string, filter?: Filter): Promise<number> {
    return this.select(tableName, filter).length;
  }
  async getRowsByFilter(tableName: string, filter?: Filter, schemaName?: string, limit?: number): Promise<Row[]> {
    this.queries.push({ tableName, filter, schemaName, limit });
    return this.select(tableName, filter).slice(0, limit);
  }
  async countRowsForAllTables() {
    return [];
  }
}

let output: string[];
beforeEach(() => {
  output = [];
  requestedUrls.length = 0;
  for (const method of ["log", "info", "error"] as const) {
    jest.spyOn(console, method).mockImplementation((...args: unknown[]) => void output.push(util.format(...args)));
  }
});
afterEach(() => {
  jest.restoreAllMocks();
  clearSecrets();
});

const unit = (extra: Partial<TestConfig> = {}, path = "/create"): TestConfig => ({
  name: "unit",
  endpointDetails: { method: "POST", url: `${root}${path}` },
  ...extra,
});

// Runs one test unit and returns whether it passed and the failures it recorded.
const run = async (runner: TestRunnerService, config: TestConfig) => {
  startRecording();
  const passed = await runner.runTest(config);
  return { passed, failures: stopRecording() };
};

const environments = () => new FakeDb({ Environments: [{ Id: 42, ContentId: "abc" }], ActionLogs: [] });

describe("variablesToSet from the database", () => {
  it("reads a value from the one matching row, keeping its type, after a response variable of the same test unit", async () => {
    const db = environments();
    const runner = new TestRunnerService(db);
    const { passed } = await run(
      runner,
      unit({
        variablesToSet: [
          { variableName: "contentId", path: "responseBody.contentId" },
          {
            variableName: "envId",
            source: "db",
            tableName: "Environments",
            queryFilter: { ContentId: "${ contentId }" },
            column: "Id",
          },
        ],
      }),
    );
    expect(passed).toBe(true);
    expect(runner.testRunVariables.envId as unknown).toBe(42);
    // At most 2 rows: enough to tell one row from several, whatever the table holds.
    expect(db.queries).toEqual([
      { tableName: "Environments", filter: { ContentId: "abc" }, schemaName: undefined, limit: 2 },
    ]);
    expect(output).toContain("📌 'envId' SET AS: 42 (from table 'Environments')");
  });

  it("lets a later test unit filter a count by the captured id", async () => {
    const db = environments();
    const runner = new TestRunnerService(db, { envId: 42 } as unknown as Record<string, string>);
    db.tables.ActionLogs.push({ EnvironmentId: 7 });
    // The server "writes" a log for environment 42 and someone else writes one for 7, during the request.
    const countRows = db.countRows.bind(db);
    let calls = 0;
    jest.spyOn(db, "countRows").mockImplementation(async (...args) => {
      if (calls++ === 1) db.tables.ActionLogs.push({ EnvironmentId: 42 }, { EnvironmentId: 7 });
      return countRows(...args);
    });
    const { passed } = await run(
      runner,
      unit({
        validation: {
          tablesToCheck: [
            {
              tableName: "ActionLogs",
              countFilter: { EnvironmentId: "${ envId : number }" },
              expectedRowCountChange: 1,
            },
          ],
        },
      }),
    );
    expect(passed).toBe(true);
  });

  it("uses the same random.hash in the request and in the capture filter", async () => {
    const db = new FakeDb({ Widgets: [] });
    jest.spyOn(db, "getRowsByFilter").mockImplementation(async (_table, filter) => [{ Id: 1, Name: filter?.Name }]);
    const runner = new TestRunnerService(db);
    await run(
      runner,
      unit({
        endpointDetails: { method: "POST", url: `${root}/create?name=w-\${ random.hash }` },
        variablesToSet: [
          {
            variableName: "name",
            source: "db",
            tableName: "Widgets",
            queryFilter: { Name: "w-${ random.hash }" },
            column: "Name",
          },
        ],
      }),
    );
    expect(requestedUrls).toEqual([`/create?name=${runner.testRunVariables.name}`]);
  });

  it.each([
    [
      "no row",
      { ContentId: "nope" },
      "Id",
      `Variable 'envId': no row in table 'Environments' matches filter '{"ContentId":"nope"}'.`,
    ],
    [
      "several rows",
      { Kind: "env" },
      "Id",
      `Variable 'envId': more than one row in table 'Environments' matches filter '{"Kind":"env"}'. The filter must match exactly one row.`,
    ],
    ["no such column", { ContentId: "abc" }, "Nope", "Variable 'envId': table 'Environments' has no column 'Nope'."],
    [
      "a null value",
      { ContentId: "abc" },
      "Parent",
      "Variable 'envId': column 'Parent' is null in table 'Environments'.",
    ],
  ])("fails the test unit for %s", async (_case, queryFilter, column, message) => {
    const db = new FakeDb({
      Environments: [
        { Id: 42, ContentId: "abc", Kind: "env", Parent: null },
        { Id: 43, ContentId: "def", Kind: "env", Parent: null },
      ],
    });
    const runner = new TestRunnerService(db);
    const { passed, failures } = await run(
      runner,
      unit({
        variablesToSet: [{ variableName: "envId", source: "db", tableName: "Environments", queryFilter, column }],
      }),
    );
    expect(passed).toBe(false);
    expect(failures).toEqual([`Error: unit - Variable Setting Failed! ${message}`]);
    expect(runner.testRunVariables.envId).toBeUndefined();
  });

  it("fails the test unit when no database is configured", async () => {
    const runner = new TestRunnerService(undefined);
    const { passed, failures } = await run(
      runner,
      unit({
        variablesToSet: [
          { variableName: "envId", source: "db", tableName: "Environments", queryFilter: { Id: 1 }, column: "Id" },
        ],
      }),
    );
    expect(passed).toBe(false);
    expect(failures).toEqual([
      "Error: unit - Variable Setting Failed! Variable 'envId': reading a variable from the database needs databaseConnectionOptions in the setup config.",
    ]);
  });

  it("does not read the database when the status code check fails", async () => {
    const db = environments();
    const runner = new TestRunnerService(db);
    const { passed } = await run(
      runner,
      unit(
        {
          variablesToSet: [
            { variableName: "envId", source: "db", tableName: "Environments", queryFilter: { Id: 42 }, column: "Id" },
          ],
        },
        "/fail",
      ),
    );
    expect(passed).toBe(false);
    expect(db.queries).toEqual([]);
  });

  it("redacts a sensitive value", async () => {
    const uninstall = installConsoleRedaction();
    const db = new FakeDb({ Keys: [{ Id: 1, Secret: "db-secret-value-123456" }] });
    const runner = new TestRunnerService(db);
    await run(
      runner,
      unit({
        variablesToSet: [
          {
            variableName: "key",
            source: "db",
            tableName: "Keys",
            queryFilter: { Id: 1 },
            column: "Secret",
            sensitive: true,
          },
        ],
      }),
    );
    expect(runner.testRunVariables.key).toBe("db-secret-value-123456");
    expect(output.join("\n")).not.toContain("db-secret-value");
    expect(output).toContain("📌 'key' SET AS: [redacted] (from table 'Keys')");
    uninstall();
  });
});

// A sensitive capture whose path uses a variable that an earlier entry of the same unit sets.
describe("sensitive captures with dependent paths, and the response diagnostics", () => {
  const showBody = { debugResponseOptions: { showBody: true } };
  const BODY_SECRET = "resp-secret-value-987";
  const HEADER_SECRET = "hdr-secret-value-555";
  // field from the response body, or from the Name column of table Fields (row 1).
  const fieldFromBody = { variableName: "field", path: "responseBody.field" };
  const fieldFromDb = {
    variableName: "field",
    source: "db" as const,
    tableName: "Fields",
    queryFilter: { Id: 1 },
    column: "Name",
  };
  const sensitive = (variableName: string, path: string) => ({ variableName, path, sensitive: true });

  // Runs one unit with console redaction on, and returns whether it passed and everything printed.
  const runRedacted = async (runner: TestRunnerService, extra: Partial<TestConfig>, path = "/secret") => {
    const uninstall = installConsoleRedaction();
    try {
      const { passed } = await run(runner, unit(extra, path));
      return { passed, printed: output.join("\n") };
    } finally {
      uninstall();
    }
  };

  it("redacts the value in the printed body when the status check passes", async () => {
    const runner = new TestRunnerService(undefined, {}, showBody);
    const { passed, printed } = await runRedacted(runner, {
      variablesToSet: [fieldFromBody, sensitive("token", "responseBody.${ field }")],
    });
    expect(passed).toBe(true);
    expect(runner.testRunVariables.token).toBe(BODY_SECRET);
    expect(printed).toContain("Body:");
    expect(printed).not.toContain(BODY_SECRET);
  });

  it("redacts the value in the printed body when the status check fails, and sets no variable", async () => {
    const runner = new TestRunnerService(undefined, {}, showBody);
    const { passed, printed } = await runRedacted(
      runner,
      { variablesToSet: [fieldFromBody, sensitive("token", "responseBody.${ field }")] },
      "/fail-secret",
    );
    expect(passed).toBe(false);
    expect(runner.testRunVariables.field).toBeUndefined();
    expect(runner.testRunVariables.token).toBeUndefined();
    expect(printed).not.toContain(BODY_SECRET);
  });

  it.each([
    ["a sensitive path depends on a database capture", {}],
    // field is "contentId" from an earlier unit; the DB capture changes it to "token" first.
    ["a database capture changes a variable that a sensitive path uses", { field: "contentId" }],
  ])("hides the body when %s", async (_case, initial) => {
    const db = new FakeDb({ Fields: [{ Id: 1, Name: "token" }] });
    const runner = new TestRunnerService(db, initial, showBody);
    const { passed, printed } = await runRedacted(runner, {
      variablesToSet: [fieldFromDb, sensitive("token", "responseBody.${ field }")],
    });
    expect(passed).toBe(true);
    expect(runner.testRunVariables.token).toBe(BODY_SECRET);
    expect(printed).not.toContain(BODY_SECRET);
    expect(printed).toContain("Body and headers hidden");
  });

  it("hides the headers too when a sensitive header capture cannot be resolved", async () => {
    const db = new FakeDb({ Fields: [{ Id: 1, Name: "x-nonce" }] });
    const runner = new TestRunnerService(db, {}, { debugResponseOptions: { showBody: true, showHeaders: true } });
    const { passed, printed } = await runRedacted(runner, {
      variablesToSet: [fieldFromDb, sensitive("nonce", "responseHeader.${ field }")],
    });
    expect(passed).toBe(true);
    expect(runner.testRunVariables.nonce).toBe(HEADER_SECRET);
    expect(printed).not.toContain(HEADER_SECRET);
    expect(printed).not.toContain(BODY_SECRET);
  });

  it("skips testRunHash in the early pass, as the capture itself does", async () => {
    // testRunHash is reserved: an entry that names it sets nothing, so a later path that uses it must resolve with
    // the real hash. Here the real hash is "token", so the secret is the value at responseBody.token. If the early
    // pass set testRunHash to "field" (from decoy), it would register responseBody.field instead.
    const runner = new TestRunnerService(undefined, {}, showBody);
    runner.testRunVariables.testRunHash = "token";
    const { passed, printed } = await runRedacted(runner, {
      variablesToSet: [
        { variableName: "testRunHash", path: "responseBody.decoy" },
        sensitive("secret", "responseBody.${ testRunHash }"),
      ],
    });
    expect(passed).toBe(true);
    expect(runner.testRunVariables.secret).toBe(BODY_SECRET);
    expect(printed).not.toContain(BODY_SECRET);
  });

  // The status check fails, so the DB capture and the sensitive capture never run, and the value is never
  // registered. A failed assertion on it must not print it.
  it("hides the actual value in assertion messages when a sensitive value could not be registered", async () => {
    const db = new FakeDb({ Fields: [{ Id: 1, Name: "token" }] });
    const runner = new TestRunnerService(db);
    const { passed, printed } = await runRedacted(
      runner,
      {
        variablesToSet: [fieldFromDb, sensitive("token", "responseBody.${ field }")],
        validation: { assertions: [{ path: "responseBody.token", assertion: "value = 'other'" }] },
      },
      "/fail-secret",
    );
    expect(passed).toBe(false);
    expect(printed).not.toContain(BODY_SECRET);
    expect(printed).toContain('Assertion Failed for "responseBody.token"');
  });
});
