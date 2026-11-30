import fs from "node:fs";
import path from "node:path";
import { ValidateFunction } from "ajv";
import setupConfigValidator from "./setupConfig.mjs";
import { secretsConfigValidator } from "./secretsConfig.mjs";
import { testUnitsConfigValidator } from "./testConfig.mjs";
import { schemaFiles } from "./schemas.mjs";

// M3: the JSON Schema files shipped for editors are generated from the TypeBox schemas the validators use.
describe("schemas/*.json", () => {
  it("lists the three config schemas", () => {
    expect(Object.keys(schemaFiles()).sort()).toEqual([
      "secrets.schema.json",
      "setup.schema.json",
      "test-units.schema.json",
    ]);
  });

  it.each(Object.entries(schemaFiles()))("%s is up to date (run `npm run schemas`)", (fileName, schema) => {
    const committed = JSON.parse(fs.readFileSync(path.join(process.cwd(), "schemas", fileName), "utf8"));
    expect(committed).toEqual(JSON.parse(JSON.stringify(schema)));
  });

  it.each(Object.entries(schemaFiles()))("%s has a $id and a title", (fileName, schema) => {
    expect(schema.$id).toBe(`https://unpkg.com/witcher/schemas/${fileName}`);
    expect(typeof schema.title).toBe("string");
  });
});

describe("root $schema key", () => {
  const minimal: [string, ValidateFunction, Record<string, unknown>][] = [
    ["setup", setupConfigValidator, { testUnitsConfigs: [] }],
    ["secrets", secretsConfigValidator, {}],
    ["test units", testUnitsConfigValidator, { testUnits: [] }],
  ];

  it.each(minimal)("%s config accepts a $schema string", (kind, validate, config) => {
    expect(validate({ ...config, $schema: `./node_modules/witcher/schemas/${kind}.schema.json` })).toBe(true);
  });

  it.each(minimal)("%s config rejects a $schema that is not a string", (_kind, validate, config) => {
    expect(validate({ ...config, $schema: 1 })).toBe(false);
  });

  it.each(minimal.filter(([kind]) => kind !== "secrets"))(
    "%s config still rejects other unknown root keys",
    (_kind, validate, config) => {
      expect(validate({ ...config, $schema: "x", schema: "x" })).toBe(false);
    },
  );
});
