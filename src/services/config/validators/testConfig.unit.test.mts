import { jest } from "@jest/globals";
import { testUnitsConfigValidator, validateConfigsAndExtractTestSet } from "./testConfig.mjs";
import { TestUnitsConfigRaw } from "../../../models/models.mjs";

const unit = (extra: Record<string, unknown> = {}) => ({
  name: "u",
  endpointDetails: { method: "GET", url: "http://x" },
  ...extra,
});
const valid = (testUnit: Record<string, unknown>) => testUnitsConfigValidator({ testUnits: [testUnit] });

beforeEach(() => {
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe("test unit schema: statusCode (B10)", () => {
  it.each([[200], [["200-299"]], [["201"]], [["400-499", "200-299"]], [[201, "300-399"]], [["2xx"]], [["5XX", "404"]]])(
    "accepts %j",
    (statusCode) => expect(valid(unit({ validation: { statusCode } }))).toBe(true),
  );

  // These could never match a response: "201 " or "40x" is not a code, range or class, so the test always failed with
  // "Expected: 201 | Got: 201".
  it.each([[["2x"]], [["6xx"]], [["40x"]], [["201 "]], [["200-"]], [[]], ["200"], [99], [600]])(
    "rejects %j",
    (statusCode) => expect(valid(unit({ validation: { statusCode } }))).toBe(false),
  );
});

describe("test unit schema: unknown keys are rejected, so typos are not silently ignored (B10)", () => {
  it.each([
    ["validation", unit({ validation: { statuscode: 201 } })],
    ["endpointDetails", unit({ endpointDetails: { method: "GET", url: "http://x", header: {} } })],
    ["tablesToCheck[]", unit({ validation: { tablesToCheck: [{ tableName: "t", expectedRowCountChang: 1 }] } })],
    ["variablesToSet[]", unit({ variablesToSet: [{ variableName: "v", path: "responseBody", sensitve: true }] })],
  ])("in %s", (_where, testUnit) => expect(valid(testUnit)).toBe(false));

  it("still accepts every documented key", () => {
    expect(
      valid(
        unit({
          description: "d",
          waitForMs: 0,
          endpointDetails: { method: "POST", url: "http://x", headers: { a: "b" }, body: { c: 1 }, timeoutMs: 5 },
          variablesToSet: [{ variableName: "v", path: "responseBody", sensitive: true }],
          validation: {
            statusCode: 201,
            assertions: [{ path: "responseBody", assertion: "exists" }],
            tablesToCheck: [
              {
                tableName: "t",
                schemaName: "s",
                expectedRowCountChange: 1,
                rowChecks: [{ queryFilter: { id: 1 }, rowCountAssertion: "= 1", columnChecks: { a: "value = 1" } }],
              },
            ],
            tablesHaveNoUnexpectedRowCountChanges: true,
          },
        }),
      ),
    ).toBe(true);
  });
});

describe("typed variables without spaces (B10)", () => {
  const extract = (url: string) =>
    validateConfigsAndExtractTestSet(
      [{ testUnits: [unit({ endpointDetails: { method: "GET", url } })] }] as unknown as TestUnitsConfigRaw[],
      ["n"],
    );

  it("accepts ${n:number} like ${ n : number }", () => {
    expect(() => extract("http://x/${n:number}")).not.toThrow();
    expect(() => extract("http://x/${ n : number }")).not.toThrow();
  });
});
