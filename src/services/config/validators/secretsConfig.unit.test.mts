import { ValidateFunction } from "ajv";
import { secretsConfigValidator } from "./secretsConfig.mjs";

describe("DB connection options test", () => {
  let validate: ValidateFunction;
  beforeEach(() => {
    validate = secretsConfigValidator;
  });

  it("should allow databaseConnectionOptions not to be present", () => {
    const dataToValidate = {};
    const result = validate(dataToValidate);

    expect(validate.errors).toBeNull();
    expect(result).toBeTruthy();
  });
});

// S4: the secrets file may hold initialTestRunVariables (for example API keys of the services under test).
describe("secrets config: initialTestRunVariables (S4)", () => {
  it("accepts an object", () => {
    expect(secretsConfigValidator({ initialTestRunVariables: { apiKey: "x" } })).toBe(true);
  });

  it("rejects other types", () => {
    expect(secretsConfigValidator({ initialTestRunVariables: "x" })).toBe(false);
    expect(secretsConfigValidator({ initialTestRunVariables: ["x"] })).toBe(false);
  });
});
