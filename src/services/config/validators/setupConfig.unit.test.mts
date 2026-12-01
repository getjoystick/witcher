import setupConfigValidator from "./setupConfig.mjs";
import { testUnitsConfigValidator } from "./testConfig.mjs";

describe("setup config: testRunnerOptions", () => {
  const base = { testUnitsConfigs: ["units.json"] };

  it("accepts debugResponseOptions on its own (existing behaviour)", () => {
    const debugResponseOptions = { showBody: true, showHeaders: false, showStatusCode: true };
    expect(setupConfigValidator({ ...base, testRunnerOptions: { debugResponseOptions } })).toBe(true);
  });

  it("accepts requestTimeoutMs without debugResponseOptions", () => {
    expect(setupConfigValidator({ ...base, testRunnerOptions: { requestTimeoutMs: 5000 } })).toBe(true);
  });

  it.each([0, -1, 1.5, "5000"])("rejects requestTimeoutMs: %j", (requestTimeoutMs) => {
    expect(setupConfigValidator({ ...base, testRunnerOptions: { requestTimeoutMs } })).toBe(false);
  });
});

describe("test unit config: endpointDetails.timeoutMs", () => {
  const withTimeout = (timeoutMs: unknown) => ({
    testUnits: [{ name: "t", endpointDetails: { method: "GET", url: "http://x", headers: {}, timeoutMs } }],
  });

  it("accepts a positive integer", () => {
    expect(testUnitsConfigValidator(withTimeout(1000))).toBe(true);
  });

  it.each([0, -5, "1000"])("rejects %j", (timeoutMs) => {
    expect(testUnitsConfigValidator(withTimeout(timeoutMs))).toBe(false);
  });
});
