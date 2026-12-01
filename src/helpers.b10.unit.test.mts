import { jest } from "@jest/globals";
import { AxiosResponse } from "axios";
import { checkStatusCode, randomHash, setTestRunVariablesFromResponse } from "./helpers.mjs";

afterEach(() => jest.restoreAllMocks());

describe("checkStatusCode (B10)", () => {
  it("matches a single code given as text or as a number in the list", () => {
    expect(checkStatusCode(201, ["201"])).toBe(true);
    expect(checkStatusCode(202, ["201"])).toBe(false);
    expect(checkStatusCode(201, [201])).toBe(true);
  });

  it('matches a status class written as "Nxx" or "NXX"', () => {
    expect(checkStatusCode(503, ["5xx"])).toBe(true);
    expect(checkStatusCode(500, ["5XX"])).toBe(true);
    expect(checkStatusCode(599, ["5xx"])).toBe(true);
    expect(checkStatusCode(404, ["5xx"])).toBe(false);
    expect(checkStatusCode(201, ["4xx", "2xx"])).toBe(true);
  });

  it("still matches numbers and ranges", () => {
    expect(checkStatusCode(200, 200)).toBe(true);
    expect(checkStatusCode(404, ["200-299", "400-499"])).toBe(true);
    expect(checkStatusCode(500, ["200-299", "400-499"])).toBe(false);
  });
});

describe("randomHash (B10)", () => {
  // Documented as a fixed-length hash; Math.random().toString(36) sometimes gave fewer than 6 characters.
  it("is always 6 lowercase letters or digits", () => {
    for (let i = 0; i < 2000; i++) {
      expect(randomHash()).toMatch(/^[a-z0-9]{6}$/);
    }
  });
});

describe("setTestRunVariablesFromResponse (B10)", () => {
  it("sets a variable to null instead of crashing", () => {
    jest.spyOn(console, "log").mockImplementation(() => {});
    const variables: Record<string, unknown> = {};
    setTestRunVariablesFromResponse(variables, [{ variableName: "v", path: "responseBody.value" }], {
      data: { value: null },
      headers: {},
    } as unknown as AxiosResponse);
    expect(variables.v).toBeNull();
  });
});
