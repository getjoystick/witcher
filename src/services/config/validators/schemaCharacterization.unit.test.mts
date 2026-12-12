import Ajv, { ValidateFunction } from "ajv";
import setupConfigValidator from "./setupConfig.mjs";
import { secretsConfigValidator } from "./secretsConfig.mjs";
import { testUnitsConfigValidator } from "./testConfig.mjs";
import { databaseConnectionOptionsValidator, formatValidationError } from "./shared.mjs";

// M3: pins what the config validators accept and reject, so the schemas can be rewritten without changing behaviour.
// Each case is [description, input, expected]; for an unknown key, expected is "unknown:<key>", which also pins the
// Ajv error the loaders print (keyword "additionalProperties", naming the key).

type Expected = boolean | `unknown:${string}`;
type Case = [string, unknown, Expected];

const db = { dbms: "postgresql", host: "h", user: "u", password: "p", database: "d" };
const unit = { name: "n", endpointDetails: { method: "GET", url: "u" } };
const units = (testUnit: Record<string, unknown>) => ({ testUnits: [testUnit] });
const withEndpoint = (extra: Record<string, unknown>) =>
  units({ ...unit, endpointDetails: { ...unit.endpointDetails, ...extra } });
const withValidation = (validation: unknown) => units({ ...unit, validation });
const withTable = (table: Record<string, unknown>) => withValidation({ tablesToCheck: [{ tableName: "t", ...table }] });
const withRowCheck = (rowCheck: unknown) => withTable({ rowChecks: [rowCheck] });
const responseVar = { variableName: "v", path: "p" };
const dbVar = { variableName: "v", source: "db", tableName: "t", queryFilter: { id: 1 }, column: "c" };
const setup = (extra: Record<string, unknown>) => ({ testUnitsConfigs: ["a"], ...extra });

const check = (validate: ValidateFunction, input: unknown, expected: Expected) => {
  const result = validate(input);
  if (typeof expected === "boolean") {
    expect(result).toBe(expected);
    return;
  }
  expect(result).toBe(false);
  const key = expected.slice("unknown:".length);
  expect(validate.errors).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ keyword: "additionalProperties", params: { additionalProperty: key } }),
    ]),
  );
};

const dbCases: Case[] = [
  ["minimal", db, true],
  ["mysql", { ...db, dbms: "mysql" }, true],
  ["all fields", { ...db, port: 5432, ssl: true, sslCertificate: "c" }, true],
  ["port as float", { ...db, port: 54.5 }, true],
  ["port as string", { ...db, port: "5432" }, false],
  ["unknown dbms", { ...db, dbms: "oracle" }, false],
  ["dbms missing", { ...db, dbms: undefined }, false],
  ...(["dbms", "host", "user", "password", "database"].map((key) => {
    const copy: Record<string, unknown> = { ...db };
    delete copy[key];
    return [`${key} missing`, copy, false] as Case;
  }) as Case[]),
  ["host as number", { ...db, host: 1 }, false],
  ["ssl as string", { ...db, ssl: "true" }, false],
  ["sslCertificate as number", { ...db, sslCertificate: 1 }, false],
  ["sslCertificatePath alone", { ...db, sslCertificatePath: "/p" }, true],
  ["both certificates", { ...db, sslCertificate: "c", sslCertificatePath: "/p" }, false],
  ["ssl false alone", { ...db, ssl: false }, true],
  ["ssl true with path", { ...db, ssl: true, sslCertificatePath: "/p" }, true],
  ["ssl false with certificate", { ...db, ssl: false, sslCertificate: "c" }, false],
  ["ssl false with path", { ...db, ssl: false, sslCertificatePath: "/p" }, false],
  ["unknown key", { ...db, sslMode: "require" }, "unknown:sslMode"],
  ["$schema", { ...db, $schema: "x" }, "unknown:$schema"],
  ["array", [db], false],
  ["null", null, false],
];

const setupCases: Case[] = [
  ["minimal", setup({}), true],
  ["empty testUnitsConfigs", { testUnitsConfigs: [] }, true],
  ["testUnitsConfigs missing", {}, false],
  ["testUnitsConfigs as string", { testUnitsConfigs: "a" }, false],
  ["testUnitsConfigs item as number", { testUnitsConfigs: [1] }, false],
  ["unknown root key", setup({ extra: 1 }), "unknown:extra"],
  ["string root", "x", false],
  ["array root", [], false],
  ["null root", null, false],
  ["databaseConnectionOptions", setup({ databaseConnectionOptions: db }), true],
  ["databaseConnectionOptions invalid", setup({ databaseConnectionOptions: { ...db, host: 1 } }), false],
  ["databaseConnectionOptions unknown key", setup({ databaseConnectionOptions: { ...db, extra: 1 } }), "unknown:extra"],
  [
    "databaseConnectionOptions both certificates",
    setup({ databaseConnectionOptions: { ...db, sslCertificate: "c", sslCertificatePath: "/p" } }),
    false,
  ],
  ["initialTestRunVariables strings", setup({ initialTestRunVariables: { a: "b" } }), true],
  ["initialTestRunVariables non-strings", setup({ initialTestRunVariables: { a: 1, b: {}, c: null } }), true],
  ["initialTestRunVariables empty", setup({ initialTestRunVariables: {} }), true],
  ["initialTestRunVariables array", setup({ initialTestRunVariables: ["a"] }), false],
  ["initialTestRunVariables string", setup({ initialTestRunVariables: "a" }), false],
  ["testRunnerOptions empty", setup({ testRunnerOptions: {} }), true],
  ["testRunnerOptions unknown key", setup({ testRunnerOptions: { extra: 1 } }), "unknown:extra"],
  ["testRunnerOptions as array", setup({ testRunnerOptions: [] }), false],
  ["requestTimeoutMs 1", setup({ testRunnerOptions: { requestTimeoutMs: 1 } }), true],
  ["requestTimeoutMs 0", setup({ testRunnerOptions: { requestTimeoutMs: 0 } }), false],
  ["requestTimeoutMs float", setup({ testRunnerOptions: { requestTimeoutMs: 1.5 } }), false],
  ["requestTimeoutMs string", setup({ testRunnerOptions: { requestTimeoutMs: "1" } }), false],
  ["debugResponseOptions empty", setup({ testRunnerOptions: { debugResponseOptions: {} } }), true],
  [
    "debugResponseOptions all",
    setup({
      testRunnerOptions: {
        debugResponseOptions: { showRequestErrors: true, showBody: false, showHeaders: true, showStatusCode: false },
      },
    }),
    true,
  ],
  [
    "debugResponseOptions non-boolean",
    setup({ testRunnerOptions: { debugResponseOptions: { showBody: "yes" } } }),
    false,
  ],
  [
    "debugResponseOptions unknown key",
    setup({ testRunnerOptions: { debugResponseOptions: { showCookies: true } } }),
    "unknown:showCookies",
  ],
];

const secretsCases: Case[] = [
  ["empty", {}, true],
  ["databaseConnectionOptions", { databaseConnectionOptions: db }, true],
  ["databaseConnectionOptions invalid", { databaseConnectionOptions: { ...db, dbms: "x" } }, false],
  ["databaseConnectionOptions unknown key", { databaseConnectionOptions: { ...db, extra: 1 } }, "unknown:extra"],
  [
    "databaseConnectionOptions ssl false with certificate",
    { databaseConnectionOptions: { ...db, ssl: false, sslCertificate: "c" } },
    false,
  ],
  ["initialTestRunVariables", { initialTestRunVariables: { a: "b", c: 1 } }, true],
  ["initialTestRunVariables array", { initialTestRunVariables: ["a"] }, false],
  ["initialTestRunVariables string", { initialTestRunVariables: "a" }, false],
  // Rejected like the other configs: a typo such as "databaseConnectionOption" silently disabled database checks.
  ["unknown root key", { extra: 1 }, "unknown:extra"],
  ["typo of databaseConnectionOptions", { databaseConnectionOption: {} }, "unknown:databaseConnectionOption"],
  ["string root", "x", false],
  ["array root", [], false],
  ["null root", null, false],
];

const testUnitsCases: Case[] = [
  ["minimal", units(unit), true],
  ["no test units", { testUnits: [] }, true],
  ["testUnits missing", {}, false],
  ["testUnits as object", { testUnits: unit }, false],
  ["unknown root key", { ...units(unit), extra: 1 }, "unknown:extra"],
  ["string root", "x", false],
  ["array root", [unit], false],
  ["null root", null, false],
  // test unit
  ["name missing", units({ endpointDetails: unit.endpointDetails }), false],
  ["endpointDetails missing", units({ name: "n" }), false],
  ["name as number", units({ ...unit, name: 1 }), false],
  ["description", units({ ...unit, description: "d" }), true],
  ["description as number", units({ ...unit, description: 1 }), false],
  ["unknown test unit key", units({ ...unit, extra: 1 }), "unknown:extra"],
  ["test unit as string", { testUnits: ["x"] }, false],
  ["waitForMs 0", units({ ...unit, waitForMs: 0 }), true],
  ["waitForMs float", units({ ...unit, waitForMs: 1.5 }), true],
  ["waitForMs negative", units({ ...unit, waitForMs: -1 }), false],
  ["waitForMs string", units({ ...unit, waitForMs: "1" }), false],
  // endpointDetails
  ["method missing", units({ ...unit, endpointDetails: { url: "u" } }), false],
  ["url missing", units({ ...unit, endpointDetails: { method: "GET" } }), false],
  ["method as number", withEndpoint({ method: 1 }), false],
  ["any method string", withEndpoint({ method: "whatever" }), true],
  ["unknown endpointDetails key", withEndpoint({ query: {} }), "unknown:query"],
  ["headers strings", withEndpoint({ headers: { a: "b" } }), true],
  ["headers non-strings", withEndpoint({ headers: { a: 1, b: null } }), true],
  ["headers array", withEndpoint({ headers: ["a"] }), false],
  ["headers string", withEndpoint({ headers: "a" }), false],
  ["body object", withEndpoint({ body: { a: 1 } }), true],
  ["body null", withEndpoint({ body: null }), true],
  ["body string", withEndpoint({ body: "x" }), true],
  ["body array", withEndpoint({ body: [1] }), true],
  ["timeoutMs 1", withEndpoint({ timeoutMs: 1 }), true],
  ["timeoutMs 0", withEndpoint({ timeoutMs: 0 }), false],
  ["timeoutMs float", withEndpoint({ timeoutMs: 1.5 }), false],
  // variablesToSet
  ["variablesToSet", units({ ...unit, variablesToSet: [{ variableName: "v", path: "p", sensitive: true }] }), true],
  ["variablesToSet empty", units({ ...unit, variablesToSet: [] }), true],
  ["variablesToSet path missing", units({ ...unit, variablesToSet: [{ variableName: "v" }] }), false],
  ["variablesToSet variableName missing", units({ ...unit, variablesToSet: [{ path: "p" }] }), false],
  [
    "variablesToSet sensitive string",
    units({ ...unit, variablesToSet: [{ variableName: "v", path: "p", sensitive: "y" }] }),
    false,
  ],
  [
    "variablesToSet unknown key",
    units({ ...unit, variablesToSet: [{ variableName: "v", path: "p", extra: 1 }] }),
    "unknown:extra",
  ],
  ["variablesToSet as object", units({ ...unit, variablesToSet: { variableName: "v", path: "p" } }), false],
  // variablesToSet from the database
  [
    "variablesToSet source response",
    units({ ...unit, variablesToSet: [{ ...responseVar, source: "response" }] }),
    true,
  ],
  ["variablesToSet db", units({ ...unit, variablesToSet: [dbVar] }), true],
  ["variablesToSet db all", units({ ...unit, variablesToSet: [{ ...dbVar, schemaName: "s", sensitive: true }] }), true],
  [
    "variablesToSet db operator filter",
    units({ ...unit, variablesToSet: [{ ...dbVar, queryFilter: { id: { ">": 1 } } }] }),
    true,
  ],
  ...(["tableName", "queryFilter", "column"].map((key) => {
    const copy: Record<string, unknown> = { ...dbVar };
    delete copy[key];
    return [`variablesToSet db ${key} missing`, units({ ...unit, variablesToSet: [copy] }), false] as Case;
  }) as Case[]),
  ["variablesToSet db with path", units({ ...unit, variablesToSet: [{ ...dbVar, path: "p" }] }), "unknown:path"],
  ["variablesToSet db empty filter", units({ ...unit, variablesToSet: [{ ...dbVar, queryFilter: {} }] }), false],
  [
    "variablesToSet response with column",
    units({ ...unit, variablesToSet: [{ ...responseVar, column: "c" }] }),
    "unknown:column",
  ],
  ["variablesToSet unknown source", units({ ...unit, variablesToSet: [{ ...responseVar, source: "file" }] }), false],
  // validation
  ["validation empty", withValidation({}), true],
  ["validation as array", withValidation([]), false],
  ["unknown validation key", withValidation({ statuscode: 200 }), "unknown:statuscode"],
  ["tablesHaveNoUnexpectedRowCountChanges", withValidation({ tablesHaveNoUnexpectedRowCountChanges: true }), true],
  [
    "tablesHaveNoUnexpectedRowCountChanges string",
    withValidation({ tablesHaveNoUnexpectedRowCountChanges: "y" }),
    false,
  ],
  // statusCode
  ["statusCode 200", withValidation({ statusCode: 200 }), true],
  ["statusCode 100", withValidation({ statusCode: 100 }), true],
  ["statusCode 599", withValidation({ statusCode: 599 }), true],
  ["statusCode 99", withValidation({ statusCode: 99 }), false],
  ["statusCode 600", withValidation({ statusCode: 600 }), false],
  ["statusCode float", withValidation({ statusCode: 200.5 }), false],
  ["statusCode string", withValidation({ statusCode: "200" }), false],
  ["statusCode class string", withValidation({ statusCode: "2xx" }), false],
  ["statusCode list", withValidation({ statusCode: [200, "2xx", "200-299", "5XX"] }), true],
  ["statusCode list empty", withValidation({ statusCode: [] }), false],
  ["statusCode list 6xx", withValidation({ statusCode: ["6xx"] }), false],
  ["statusCode list 600", withValidation({ statusCode: [600] }), false],
  ["statusCode list boolean", withValidation({ statusCode: [true] }), false],
  ["statusCode list bad range", withValidation({ statusCode: ["200-600"] }), false],
  ["statusCode list padded", withValidation({ statusCode: [" 200"] }), false],
  ["statusCode list numeric string", withValidation({ statusCode: ["200"] }), true],
  ["statusCode list nested", withValidation({ statusCode: [[200]] }), false],
  ["statusCode object", withValidation({ statusCode: { code: 200 } }), false],
  // assertions
  ["assertions", withValidation({ assertions: [{ path: "a", assertion: "exists" }] }), true],
  ["assertions empty", withValidation({ assertions: [] }), true],
  ["assertion missing", withValidation({ assertions: [{ path: "a" }] }), false],
  ["assertion path missing", withValidation({ assertions: [{ assertion: "exists" }] }), false],
  ["assertion as number", withValidation({ assertions: [{ path: "a", assertion: 1 }] }), false],
  [
    "assertions unknown key",
    withValidation({ assertions: [{ path: "a", assertion: "exists", extra: 1 }] }),
    "unknown:extra",
  ],
  // tablesToCheck
  ["table minimal", withTable({}), true],
  ["table all", withTable({ schemaName: "s", expectedRowCountChange: 1.5, rowChecks: [] }), true],
  ["table tableName missing", withValidation({ tablesToCheck: [{ schemaName: "s" }] }), false],
  ["table expectedRowCountChange string", withTable({ expectedRowCountChange: "1" }), false],
  ["table expectedRowCountChange negative", withTable({ expectedRowCountChange: -2 }), true],
  ["table unknown key", withTable({ expectedDelta: 1 }), "unknown:expectedDelta"],
  ["tablesToCheck as object", withValidation({ tablesToCheck: { tableName: "t" } }), false],
  // rowChecks
  ["rowCheck columnChecks", withRowCheck({ columnChecks: { a: "exists" } }), true],
  ["rowCheck columnChecks non-strings", withRowCheck({ columnChecks: { a: 1 } }), true],
  ["rowCheck columnChecks empty", withRowCheck({ columnChecks: {} }), true],
  ["rowCheck rowCountAssertion", withRowCheck({ rowCountAssertion: "value = 1" }), true],
  ["rowCheck both", withRowCheck({ columnChecks: { a: "exists" }, rowCountAssertion: "value = 1" }), true],
  ["rowCheck with queryFilter", withRowCheck({ queryFilter: { id: 1 }, columnChecks: { a: "exists" } }), true],
  ["rowCheck empty", withRowCheck({}), false],
  ["rowCheck queryFilter alone", withRowCheck({ queryFilter: { id: 1 } }), false],
  ["rowCheck columnChecks array", withRowCheck({ columnChecks: ["a"] }), false],
  ["rowCheck queryFilter array", withRowCheck({ queryFilter: [1], rowCountAssertion: "value = 1" }), false],
  ["rowCheck rowCountAssertion number", withRowCheck({ rowCountAssertion: 1 }), false],
  ["rowCheck unknown key", withRowCheck({ rowCountAssertion: "value = 1", extra: 1 }), "unknown:extra"],
  ["rowChecks as object", withTable({ rowChecks: { columnChecks: {} } }), false],
  // Filters: countFilter, and the same grammar in rowChecks[].queryFilter
  ["countFilter", withTable({ expectedRowCountChange: 1, countFilter: { a: "x", b: 1, c: true, d: null } }), true],
  [
    "countFilter operators",
    withTable({
      expectedRowCountChange: 1,
      countFilter: { a: { like: "%x%" }, b: { ">=": 1, "<": "9" }, c: { "!=": null } },
    }),
    true,
  ],
  [
    "countFilter variable",
    withTable({ expectedRowCountChange: 1, countFilter: { a: { ">": "${ id : number }" } } }),
    true,
  ],
  ["countFilter without expectedRowCountChange", withTable({ countFilter: { a: 1 } }), false],
  ["countFilter empty", withTable({ expectedRowCountChange: 1, countFilter: {} }), false],
  ["countFilter as array", withTable({ expectedRowCountChange: 1, countFilter: [1] }), false],
  [
    "countFilter unknown operator",
    withTable({ expectedRowCountChange: 1, countFilter: { a: { ilike: "x" } } }),
    "unknown:ilike",
  ],
  ["countFilter = operator", withTable({ expectedRowCountChange: 1, countFilter: { a: { "=": 1 } } }), "unknown:="],
  ["countFilter empty operator object", withTable({ expectedRowCountChange: 1, countFilter: { a: {} } }), false],
  ["countFilter array value", withTable({ expectedRowCountChange: 1, countFilter: { a: [1, 2] } }), false],
  ["countFilter like number", withTable({ expectedRowCountChange: 1, countFilter: { a: { like: 1 } } }), false],
  ["countFilter > boolean", withTable({ expectedRowCountChange: 1, countFilter: { a: { ">": true } } }), false],
  ["countFilter > null", withTable({ expectedRowCountChange: 1, countFilter: { a: { ">": null } } }), false],
  [
    "rowCheck queryFilter operators",
    withRowCheck({ queryFilter: { a: { like: "x%" }, b: null }, rowCountAssertion: "value = 1" }),
    true,
  ],
  [
    "rowCheck queryFilter object value",
    withRowCheck({ queryFilter: { a: { b: 1 } }, rowCountAssertion: "value = 1" }),
    "unknown:b",
  ],
  [
    "rowCheck queryFilter array value",
    withRowCheck({ queryFilter: { a: [1] }, rowCountAssertion: "value = 1" }),
    false,
  ],
];

describe("Config schema characterization (M3)", () => {
  describe("databaseConnectionOptions", () => {
    const validate = new Ajv().compile(databaseConnectionOptionsValidator);
    it.each(dbCases)("%s", (_description, input, expected) => check(validate, input, expected));
  });

  describe("setup config", () => {
    it.each(setupCases)("%s", (_description, input, expected) => check(setupConfigValidator, input, expected));
  });

  describe("secrets config", () => {
    it.each(secretsCases)("%s", (_description, input, expected) => check(secretsConfigValidator, input, expected));
  });

  describe("test units config", () => {
    it.each(testUnitsCases)("%s", (_description, input, expected) => check(testUnitsConfigValidator, input, expected));
  });
});

// Ajv stops at the first error, and the loaders print it: property order decides which one a user sees.
describe("First error reported (M3)", () => {
  it("checks validation.assertions before validation.statusCode", () => {
    testUnitsConfigValidator(withValidation({ statusCode: 600, assertions: [{ path: "a" }] }));
    expect(testUnitsConfigValidator.errors?.map(formatValidationError)).toEqual([
      "/testUnits/0/validation/assertions/0 must have required property 'assertion'",
    ]);
  });

  it("names an unknown filter operator and where it is", () => {
    testUnitsConfigValidator(withTable({ expectedRowCountChange: 1, countFilter: { Name: { ilike: "x" } } }));
    expect(testUnitsConfigValidator.errors?.map(formatValidationError)).toEqual([
      '/testUnits/0/validation/tablesToCheck/0/countFilter/Name must NOT have additional properties: "ilike"',
    ]);
  });

  it("says that countFilter needs expectedRowCountChange", () => {
    testUnitsConfigValidator(withTable({ countFilter: { Name: "x" } }));
    expect(testUnitsConfigValidator.errors?.map(formatValidationError)).toEqual([
      "/testUnits/0/validation/tablesToCheck/0 must have property expectedRowCountChange when property countFilter is present",
    ]);
  });

  it("says what a DB capture is missing", () => {
    testUnitsConfigValidator(
      units({ ...unit, variablesToSet: [{ variableName: "v", source: "db", tableName: "t", queryFilter: { id: 1 } }] }),
    );
    expect(testUnitsConfigValidator.errors?.map(formatValidationError)).toContain(
      "/testUnits/0/variablesToSet/0 must have required property 'column'",
    );
  });
});
