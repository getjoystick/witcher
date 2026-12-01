import { jest } from "@jest/globals";
import { checkAssertion } from "./helpers.mjs";

type Case = [value: unknown, assertion: string, expected: boolean];

const label = (value: unknown) => (value === undefined ? "undefined" : JSON.stringify(value));

const run = (cases: Case[]) =>
  it.each(cases.map(([value, assertion, expected]) => ({ value, assertion, expected, shown: label(value) })))(
    "$shown with '$assertion' -> $expected",
    ({ value, assertion, expected }) => {
      expect(checkAssertion("responseBody.x", value, assertion, false)).toBe(expected);
    },
  );

// Behaviour that is already correct and must not change.
describe("checkAssertion: existing correct behaviour", () => {
  describe("ordering operators", () => {
    run([
      [5, "value >= 5", true],
      [4, "value >= 5", false],
      [6, "value > 5", true],
      [5, "value > 5", false],
      [5, "value <= 5", true],
      [6, "value <= 5", false],
      [4, "value < 5", true],
      [5, "value < 5", false],
      ["b", "value > 'a'", true],
      ["a", "value > 'b'", false],
    ]);
  });

  // Values are compared with their own type: a numeric string is not a number (decided for 0.4.0). Write the
  // expected value with the type the response or database actually returns.
  describe("strict types", () => {
    run([
      ["10", "value > 5", false],
      ["3", "value < 5", false],
      ["5.5", "value >= 5", false],
      [10, "value > '5'", false],
      ["42", "value = 42", false],
      [42, "value = '42'", false],
      ["42", "value = '42'", true],
      [42, "value = 42", true],
      ["42", "value != 42", true],
    ]);
  });

  describe("equality operators", () => {
    run([
      ["x", "value = 'x'", true],
      ["y", "value = 'x'", false],
      [1, "value = 1", true],
      [true, "value = true", true],
      ["1", "value = 1", false],
      [undefined, "value = 1", false],
      [2, "value != 1", true],
      [1, "value != 1", false],
      [null, "value != 1", true],
    ]);
  });

  describe("exists", () => {
    run([
      [0, "exists", true],
      [false, "exists", true],
      [null, "exists", true],
      [undefined, "exists", false],
    ]);
  });

  describe("length", () => {
    run([
      [[1, 2], "length = 2", true],
      ["abc", "length > 2", true],
      [[], "length > 0", false],
      [[1], "length != 0", true],
      [undefined, "length = 0", false],
    ]);
  });

  describe("typeof", () => {
    run([
      ["x", "typeof string", true],
      [1, "typeof number", true],
      [true, "typeof boolean", true],
      [{}, "typeof object", true],
      [[1], "typeof array", true],
      ["x", "typeof number", false],
      [{}, "typeof array", false],
    ]);
  });
});

// B1: ordering and length assertions passed on missing or mismatched values.
describe("checkAssertion: missing or mismatched values fail (B1)", () => {
  describe("missing value fails every value and length operator", () => {
    run([
      [undefined, "value >= 5", false],
      [undefined, "value <= 5", false],
      [undefined, "value > 5", false],
      [undefined, "value < 5", false],
      [undefined, "value != 1", false],
      [undefined, "length > 0", false],
      [undefined, "length < 3", false],
      [undefined, "length != 0", false],
    ]);
  });

  describe("values that cannot be ordered against the expected value fail", () => {
    run([
      ["abc", "value > 5", false],
      ["abc", "value >= 5", false],
      ["abc", "value < 5", false],
      ["abc", "value <= 5", false],
      [null, "value <= 5", false],
      [null, "value >= 0", false],
      [true, "value >= 1", false],
      [{}, "value >= 1", false],
      [[3], "value >= 1", false],
      [5, "value > 'a'", false],
      ["", "value <= 5", false],
    ]);
  });

  describe("values without a length fail length assertions", () => {
    run([
      [{}, "length > 0", false],
      [{}, "length != 0", false],
      [5, "length >= 0", false],
      [null, "length != 3", false],
    ]);
  });
});

// B8: typeof null never passed; arrays and null passed "typeof object".
describe("checkAssertion: typeof uses the real type (B8)", () => {
  run([
    [null, "typeof null", true],
    [[1], "typeof object", false],
    [null, "typeof object", false],
    [{}, "typeof null", false],
    ["x", "typeof array", false],
  ]);
});

// B8 / B9: failure messages must describe the actual expectation.
describe("checkAssertion: failure messages (B8, B9)", () => {
  let errors: string[];
  let spy: jest.SpiedFunction<typeof console.error>;
  beforeEach(() => {
    errors = [];
    spy = jest.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      errors.push(args.join(" "));
    });
  });
  afterEach(() => spy.mockRestore());

  it.each([
    [1, "value >= 5", "Responded with 1. Expecting response to be at least 5."],
    [9, "value <= 5", "Responded with 9. Expecting response to be at most 5."],
    [5, "value > 5", "Responded with 5. Expecting response greater than 5."],
    [5, "value < 5", "Responded with 5. Expecting response less than 5."],
    [undefined, "value > 5", "Expecting response to have a value at this location."],
    ["abc", "value > 5", 'Responded with "abc" (string), which cannot be compared with 5 using >.'],
    [{}, "length > 0", "Responded with a value that has no length. Expecting length > 0."],
    [{}, "typeof array", "Value is of type object. Expecting type array."],
    [[1], "typeof object", "Value is of type array. Expecting type object."],
  ])("%j with '%s' prints: %s", (value, assertion, message) => {
    expect(checkAssertion("responseBody.x", value, assertion, true)).toBe(false);
    expect(errors).toEqual([`🛂 ❌ Assertion Failed for "responseBody.x": ${message}`]);
  });
});
