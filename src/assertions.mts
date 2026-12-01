import { ParsedValue } from "./models/models.mjs";

// Assertions on a value at a path. We support the following assertions:
// - exists: the value at the path must exist
// - length [<,>,<=,>=,=,!=] X: the length of the value at the path must match the comparison against X
// - value [<,>,<=,>=,=,!=] X: the value at the path must match the comparison against X
// - typeof [string, number, boolean, object, array, null]: the type of the value at the path must match the comparison

export type Operator = "=" | "!=" | "<" | ">" | "<=" | ">=";

export type ParsedAssertion =
  | { kind: "exists" }
  | { kind: "length"; operator: Operator; expected: number }
  | { kind: "typeof"; expected: string }
  | { kind: "value"; operator: Operator; expected: ParsedValue };

export type AssertionResult = { pass: true } | { pass: false; message: string };

const lengthAssertionRegex = /^length\s*(>=|<=|>|<|=|!=)\s*(\d+)$/;
const typeAssertionRegex = /^typeof\s*(string|number|boolean|object|array|null)$/;
const operatorAssertionRegex = /^value\s*(>=|<=|>|<|=|!=)\s*('?.*'?)$/;

const orderingOperators: readonly string[] = [">=", "<=", "<", ">"];

// Parses an assertion string. Throws when the assertion is not valid.
export function parseAssertion(path: string, assertion: string): ParsedAssertion {
  if (assertion === "exists") {
    return { kind: "exists" };
  }
  const lengthRegexMatch = assertion.match(lengthAssertionRegex);
  if (lengthRegexMatch) {
    return { kind: "length", operator: lengthRegexMatch[1] as Operator, expected: parseInt(lengthRegexMatch[2]) };
  }
  const typeRegexMatch = assertion.match(typeAssertionRegex);
  if (typeRegexMatch) {
    return { kind: "typeof", expected: typeRegexMatch[1] };
  }
  const operatorRegexMatch = assertion.match(operatorAssertionRegex);
  if (operatorRegexMatch) {
    const operator = operatorRegexMatch[1] as Operator;
    const expected = parseValue(operatorRegexMatch[2]);
    assertValueComparableByOperator(path, expected, operator);
    return { kind: "value", operator, expected };
  }

  throw new Error(`Error: assertion with path=${path} and assertion=${assertion} is not valid.`);
}

// Checks the value at the path against a parsed assertion. Returns the failure message instead of printing it.
export function evaluateAssertion(path: string, value: unknown, parsed: ParsedAssertion): AssertionResult {
  const errorMessagePrefix = `🛂 ❌ Assertion Failed for "${path}":`;
  switch (parsed.kind) {
    case "exists":
      if (value === undefined) {
        return { pass: false, message: `${errorMessagePrefix} Expecting response to have a value at this location.` };
      }
      return { pass: true };
    case "typeof": {
      const type = actualType(value);
      if (type !== parsed.expected) {
        return {
          pass: false,
          message: `${errorMessagePrefix} Value is of type ${type}. Expecting type ${parsed.expected}.`,
        };
      }
      return { pass: true };
    }
    case "length": {
      if (value === undefined) {
        return compare(path, value, parsed.operator, parsed.expected);
      }
      const length = value === null ? undefined : (value as { length?: unknown }).length;
      if (typeof length !== "number") {
        return {
          pass: false,
          message: `${errorMessagePrefix} Responded with a value that has no length. Expecting length ${parsed.operator} ${parsed.expected}.`,
        };
      }
      return compare(path, length, parsed.operator, parsed.expected);
    }
    case "value":
      return compare(path, value, parsed.operator, parsed.expected);
  }
}

// Compares the value at the path with the expected value using the operator.
function compare(path: string, value: unknown, operator: Operator, expected: ParsedValue): AssertionResult {
  const errorMessagePrefix = `🛂 ❌ Assertion Failed for "${path}":`;

  assertValueComparableByOperator(path, expected, operator);
  // A missing value fails every operator: e.g. "value != 1" must not pass because the field was renamed.
  if (value === undefined) {
    return { pass: false, message: `${errorMessagePrefix} Expecting response to have a value at this location.` };
  }
  switch (operator) {
    case ">=":
    case "<=":
    case ">":
    case "<": {
      // assertValueComparableByOperator guarantees a number or string for ordering operators.
      const orderable = expected as number | string;
      const actual = toOrderable(value, orderable);
      if (actual === undefined) {
        return {
          pass: false,
          message: `${errorMessagePrefix} Responded with ${JSON.stringify(value)} (${actualType(value)}), which cannot be compared with ${orderable} using ${operator}.`,
        };
      }
      const passed =
        operator === ">="
          ? actual >= orderable
          : operator === "<="
            ? actual <= orderable
            : operator === ">"
              ? actual > orderable
              : actual < orderable;
      if (!passed) {
        return {
          pass: false,
          message: `${errorMessagePrefix} Responded with ${value}. Expecting response ${orderingExpectation[operator]} ${orderable}.`,
        };
      }
      return { pass: true };
    }
    case "=":
      if (value !== expected) {
        // Different types (e.g. "42" and 42) look alike when printed, so show the types.
        if (actualType(value) !== actualType(expected)) {
          return {
            pass: false,
            message: `${errorMessagePrefix} Responded with ${JSON.stringify(value)} (${actualType(value)}). Expecting ${JSON.stringify(expected)} (${actualType(expected)}).`,
          };
        }
        return {
          pass: false,
          message: `${errorMessagePrefix} Responded with ${value}. Expecting response to equal ${expected}.`,
        };
      }
      return { pass: true };
    case "!=":
      if (value === expected) {
        return {
          pass: false,
          message: `${errorMessagePrefix} Responded with ${value}. Expecting response NOT equal to ${expected}.`,
        };
      }
      return { pass: true };
  }
}

// asserts that value can be compared using [>=, <=, >, <] operators
function assertValueComparableByOperator(path: string, value: ParsedValue, operator: Operator): void {
  if (orderingOperators.includes(operator) && typeof value !== "number" && typeof value !== "string") {
    throw new Error(
      `Error: assertion with path=${path} is invalid. Value ${value} is not comparable using operator ${operator}`,
    );
  }
}

// The type names used by "typeof" assertions: like `typeof`, but null and arrays get their own names.
function actualType(value: unknown): string {
  if (value === null) {
    return "null";
  }
  if (Array.isArray(value)) {
    return "array";
  }
  return typeof value;
}

// Ordering operators compare numbers with numbers and strings with strings, never across types: a numeric string
// is not a number. Returns undefined when not comparable.
function toOrderable(value: unknown, expected: number | string): number | string | undefined {
  return typeof value === typeof expected ? (value as number | string) : undefined;
}

const orderingExpectation: Record<">=" | "<=" | ">" | "<", string> = {
  ">=": "to be at least",
  "<=": "to be at most",
  ">": "greater than",
  "<": "less than",
};

// Parses a value from string. We support only boolean, number and string
export const parseValue = (value: string): ParsedValue => {
  if (value === "true") {
    return true;
  }
  if (value === "false") {
    return false;
  }
  if (!isNaN(Number(value))) {
    return Number(value);
  }
  if (value.match(/^'.*'$/)) {
    return value.substring(1, value.length - 1);
  }
  throw new Error(`Error: Value ${value} is not a valid value. Maybe you need to add single quotes?`);
};
