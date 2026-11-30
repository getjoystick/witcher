import fs from "node:fs";
import path from "node:path";
import stripJsonComments from "strip-json-comments";
import setupConfigValidator from "./services/config/validators/setupConfig.mjs";
import { secretsConfigValidator } from "./services/config/validators/secretsConfig.mjs";
import { testUnitsConfigValidator } from "./services/config/validators/testConfig.mjs";

// B10: README examples drifted from the code (e.g. "expectedDelta" instead of "expectedRowCountChange"), and two
// did not parse. Every JSONC example must parse and validate against the schema for its kind of config.
const readme = fs.readFileSync(path.join(process.cwd(), "readme.md"), "utf8");
const examples = [...readme.matchAll(/```jsonc\n([\s\S]*?)```/g)].map((match) => match[1]);

const minimalUnit = { name: "x", endpointDetails: { method: "GET", url: "u" } };
const validate = (example: Record<string, unknown>): boolean => {
  if ("testUnitsConfigs" in example) return setupConfigValidator(example);
  if ("testUnits" in example) return testUnitsConfigValidator(example);
  if ("name" in example) return testUnitsConfigValidator({ testUnits: [example] });
  if ("databaseConnectionOptions" in example) return secretsConfigValidator(example);
  // A fragment of a test unit, such as { "validation": ... } or { "endpointDetails": ... }.
  return testUnitsConfigValidator({ testUnits: [{ ...minimalUnit, ...example }] });
};

describe("README JSONC examples (B10)", () => {
  it("has examples", () => expect(examples.length).toBeGreaterThanOrEqual(7));

  it.each(examples.map((example, index) => [index, example.split("\n")[1]?.trim(), example]))(
    "example %i (%s) parses and validates",
    (_index, _firstLine, example) => {
      const parsed = JSON.parse(stripJsonComments(example as string));
      expect(validate(parsed)).toBe(true);
    },
  );
});
