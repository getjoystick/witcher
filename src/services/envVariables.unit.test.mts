import { ENV_VARIABLE_PREFIX, readEnvVariable, resolveEnvReferences } from "./envVariables.mjs";

// S4: secrets for the APIs under test (API keys for dev1's services) had to live in the config, readable by
// anyone with access to it. `${ env.NAME }` reads them from the environment instead. Configs may be hosted on
// Joystick and edited by others, so only variables named WITCHER_VAR_* can be read: otherwise a config could send
// GITHUB_TOKEN or the DB password to any URL.
const env = { WITCHER_VAR_KEY: "s3cret", WITCHER_VAR_PORT: "8080", WITCHER_VAR_FLAG: "true", WITCHER_VAR_EMPTY: "" };

describe("readEnvVariable (S4)", () => {
  it("reads a WITCHER_VAR_ variable", () => {
    expect(ENV_VARIABLE_PREFIX).toBe("WITCHER_VAR_");
    expect(readEnvVariable("env.WITCHER_VAR_KEY", env)).toBe("s3cret");
  });

  it("refuses variables without the WITCHER_VAR_ prefix, even when they are set", () => {
    expect(() => readEnvVariable("env.GITHUB_TOKEN", { GITHUB_TOKEN: "x" })).toThrow(
      /"GITHUB_TOKEN".*only environment variables whose names start with WITCHER_VAR_/,
    );
  });

  it("fails when the variable is unset or empty", () => {
    expect(() => readEnvVariable("env.WITCHER_VAR_MISSING", env)).toThrow(
      'Environment variable "WITCHER_VAR_MISSING" is not set.',
    );
    expect(() => readEnvVariable("env.WITCHER_VAR_EMPTY", env)).toThrow(
      'Environment variable "WITCHER_VAR_EMPTY" is not set.',
    );
  });

  it("converts to number or boolean when asked, and fails on other text", () => {
    expect(readEnvVariable("env.WITCHER_VAR_PORT", env, "number")).toBe(8080);
    expect(readEnvVariable("env.WITCHER_VAR_FLAG", env, "boolean")).toBe(true);
    expect(() => readEnvVariable("env.WITCHER_VAR_KEY", env, "number")).toThrow(/is not a number/);
    expect(() => readEnvVariable("env.WITCHER_VAR_KEY", env, "boolean")).toThrow(/is not true or false/);
  });
});

describe("resolveEnvReferences (S4)", () => {
  it("replaces env references in initial variables and leaves other references alone", () => {
    expect(
      resolveEnvReferences(
        {
          apiKey: "${ env.WITCHER_VAR_KEY }",
          bearer: "Bearer ${env.WITCHER_VAR_KEY}",
          port: "${ env.WITCHER_VAR_PORT : number }",
          other: "${ random.hash }",
          plain: 5,
        },
        env,
      ),
    ).toEqual({ apiKey: "s3cret", bearer: "Bearer s3cret", port: 8080, other: "${ random.hash }", plain: 5 });
  });

  it("fails when a referenced variable is not set", () => {
    expect(() => resolveEnvReferences({ apiKey: "${ env.WITCHER_VAR_MISSING }" }, env)).toThrow(/is not set/);
  });
});
