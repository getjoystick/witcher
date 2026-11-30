import { registerSecret } from "../redaction.mjs";

// `${ env.NAME }` reads an environment variable, so secrets for the APIs under test need not be in the config.
// Configs may be hosted on Joystick and edited by anyone with access there, so only variables whose names start
// with WITCHER_VAR_ can be read: a config must not be able to send GITHUB_TOKEN or a DB password to any URL.

export const ENV_VARIABLE_PREFIX = "WITCHER_VAR_";
const ENV_REFERENCE_PREFIX = "env.";

type Env = Record<string, string | undefined>;
export type EnvValueType = "number" | "boolean";

export function isEnvReference(variableKey: string): boolean {
  return variableKey.startsWith(ENV_REFERENCE_PREFIX);
}

// Reads `env.NAME`. Fails if NAME lacks the prefix, is unset or empty, or does not convert to `type`.
export function readEnvVariable(
  variableKey: string,
  env: Env = process.env,
  type?: EnvValueType,
): string | number | boolean {
  const name = variableKey.slice(ENV_REFERENCE_PREFIX.length);
  if (!name.startsWith(ENV_VARIABLE_PREFIX)) {
    throw new Error(
      `Environment variable "${name}" cannot be used: only environment variables whose names start with ${ENV_VARIABLE_PREFIX} are available to configs.`,
    );
  }
  const value = env[name];
  // An unset GitHub Actions secret is passed as an empty string.
  if (value === undefined || value === "") {
    throw new Error(`Environment variable "${name}" is not set.`);
  }

  if (type === undefined) {
    // Text from the environment is treated as a secret; typed numbers and booleans are not.
    registerSecret(value, env);
    return value;
  }
  if (type === "number") {
    const number = Number(value);
    if (value.trim() === "" || !Number.isFinite(number)) {
      throw new Error(`Environment variable "${name}" is not a number.`);
    }
    return number;
  }
  if (type === "boolean") {
    if (value !== "true" && value !== "false") {
      throw new Error(`Environment variable "${name}" is not true or false.`);
    }
    return value === "true";
  }
  return value;
}

const envReferenceRegex = /\${\s*(env\.[^}\s]+)\s*}/g;
const typedEnvReferenceRegex = /^\${\s*(env\.[^}\s]+)\s*:\s*(number|boolean)\s*}$/;

// Resolves `${ env.NAME }` references in the values of initialTestRunVariables. Other references are left as they
// are: initial variables are not substituted otherwise.
export function resolveEnvReferences<T extends Record<string, unknown>>(variables: T, env: Env = process.env): T {
  const resolve = (value: unknown): unknown => {
    if (typeof value !== "string") {
      return value;
    }
    const typed = value.match(typedEnvReferenceRegex);
    if (typed) {
      return readEnvVariable(typed[1], env, typed[2] as EnvValueType);
    }
    return value.replace(envReferenceRegex, (match: string, variableKey: string) =>
      String(readEnvVariable(variableKey, env)),
    );
  };
  return Object.fromEntries(Object.entries(variables).map(([key, value]) => [key, resolve(value)])) as T;
}
