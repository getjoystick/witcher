import { jest } from "@jest/globals";
import { evaluateAssertion, parseAssertion } from "./assertions.mjs";

describe("parseAssertion", () => {
  it.each([
    ["exists", { kind: "exists" }],
    ["length >= 2", { kind: "length", operator: ">=", expected: 2 }],
    ["length!=0", { kind: "length", operator: "!=", expected: 0 }],
    ["typeof array", { kind: "typeof", expected: "array" }],
    ["value = 'a b'", { kind: "value", operator: "=", expected: "a b" }],
    ["value >= 5", { kind: "value", operator: ">=", expected: 5 }],
    ["value != false", { kind: "value", operator: "!=", expected: false }],
  ])("parses '%s'", (assertion, parsed) => {
    expect(parseAssertion("p", assertion)).toEqual(parsed);
  });

  it("rejects ordering against a value that is not a number or string", () => {
    expect(() => parseAssertion("p", "value > true")).toThrow(
      new Error("Error: assertion with path=p is invalid. Value true is not comparable using operator >"),
    );
  });

  it("rejects an unknown assertion", () => {
    expect(() => parseAssertion("p", "bogus")).toThrow(
      new Error("Error: assertion with path=p and assertion=bogus is not valid."),
    );
  });

  it("rejects an unquoted string value", () => {
    expect(() => parseAssertion("p", "value = abc")).toThrow(
      new Error("Error: Value abc is not a valid value. Maybe you need to add single quotes?"),
    );
  });
});

describe("evaluateAssertion", () => {
  let spies: jest.SpiedFunction<typeof console.error>[];
  beforeEach(() => {
    spies = (["error", "info", "log", "warn", "debug"] as const).map((method) =>
      jest.spyOn(console, method).mockImplementation(() => undefined),
    );
  });
  afterEach(() => {
    for (const spy of spies) {
      spy.mockRestore();
    }
  });

  const evaluate = (value: unknown, assertion: string) => evaluateAssertion("p", value, parseAssertion("p", assertion));

  it("returns the failure message checkAssertion prints, without printing it", () => {
    expect(evaluate(3, "value >= 5")).toEqual({
      pass: false,
      message: '🛂 ❌ Assertion Failed for "p": Responded with 3. Expecting response to be at least 5.',
    });
    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled();
    }
  });

  it.each<[unknown, string]>([
    [5, "value >= 5"],
    ["a b", "value = 'a b'"],
    [[1, 2], "length = 2"],
    [null, "typeof null"],
    [0, "exists"],
  ])("%j passes '%s'", (value, assertion) => {
    expect(evaluate(value, assertion)).toEqual({ pass: true });
  });

  it.each<[unknown, string, string]>([
    [undefined, "exists", "Expecting response to have a value at this location."],
    [undefined, "length > 0", "Expecting response to have a value at this location."],
    [{}, "length > 0", "Responded with a value that has no length. Expecting length > 0."],
    [[1], "length = 2", "Responded with 1. Expecting response to equal 2."],
    [undefined, "typeof string", "Value is of type undefined. Expecting type string."],
    [1, "value != 1", "Responded with 1. Expecting response NOT equal to 1."],
    ["abc", "value > 5", 'Responded with "abc" (string), which cannot be compared with 5 using >.'],
  ])("%j fails '%s' with: %s", (value, assertion, message) => {
    expect(evaluate(value, assertion)).toEqual({ pass: false, message: `🛂 ❌ Assertion Failed for "p": ${message}` });
  });
});

describe("type mismatch messages", () => {
  it("says both types when = compares different types", () => {
    expect(evaluateAssertion("p", "42", parseAssertion("p", "value = 42"))).toEqual({
      pass: false,
      message: '🛂 ❌ Assertion Failed for "p": Responded with "42" (string). Expecting 42 (number).',
    });
  });

  it("says a numeric string cannot be ordered against a number", () => {
    expect(evaluateAssertion("p", "10", parseAssertion("p", "value > 5"))).toEqual({
      pass: false,
      message: '🛂 ❌ Assertion Failed for "p": Responded with "10" (string), which cannot be compared with 5 using >.',
    });
  });
});
