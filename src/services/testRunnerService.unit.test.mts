import TestRunnerService, { requestTimeoutMs } from "./testRunnerService.mjs";
import { TestConfig } from "../models/models.mjs";

// Variables keep the JSON type they were captured with, so they are not only strings.
const replace = (config: unknown, variables: Record<string, unknown> = {}) =>
  TestRunnerService.replaceVariables(config as TestConfig, variables as { [key: string]: string }) as unknown as Record<
    string,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    any
  >;

// Behaviour that is already correct and must not change.
describe("replaceVariables: existing behaviour", () => {
  it("substitutes a variable inside a longer string", () => {
    expect(replace({ url: "${ root }/x" }, { root: "http://h" })).toEqual({ url: "http://h/x" });
  });

  it("substitutes a number as text inside a string", () => {
    expect(replace({ url: "/items?id=${ n }" }, { n: 5 })).toEqual({ url: "/items?id=5" });
  });

  it("keeps an untyped placeholder a string, even when the value is a number", () => {
    expect(replace({ id: "${ n }" }, { n: 5 })).toEqual({ id: "5" });
  });

  it("turns a typed number placeholder into a number", () => {
    expect(replace({ body: { count: "${ n : number }" } }, { n: 5 })).toEqual({ body: { count: 5 } });
  });

  it("turns a typed boolean placeholder into a boolean", () => {
    expect(replace({ body: { on: "${ b : boolean }" } }, { b: true })).toEqual({ body: { on: true } });
  });

  it("rejects a typed placeholder whose value is a string", () => {
    expect(() => replace({ count: "${ s : number }" }, { s: "five" })).toThrow('Variable "s" is not correct type.');
  });

  it("rejects an unknown variable", () => {
    expect(() => replace({ url: "${ nope }" })).toThrow('Variable "nope" not found.');
  });

  it("substitutes variables in object keys", () => {
    expect(replace({ headers: { "${ h }": "v" } }, { h: "X-Id" })).toEqual({ headers: { "X-Id": "v" } });
  });

  it("substitutes inside arrays and nested objects", () => {
    expect(replace({ body: { items: ["${ a }", { k: "${ a }" }] } }, { a: "z" })).toEqual({
      body: { items: ["z", { k: "z" }] },
    });
  });

  it("leaves numbers, booleans and null in the config untouched", () => {
    const config = { waitForMs: 10, body: { on: false, none: null, list: [1, 2] } };
    expect(replace(config)).toEqual(config);
  });

  it("uses one random.hash and one dateTime.now per test unit", () => {
    const out = replace({ a: "${random.hash}|${random.hash}", b: "${dateTime.now}|${dateTime.now}" });
    const [h1, h2] = out.a.split("|");
    const [d1, d2] = out.b.split("|");
    expect(h1).toBe(h2);
    expect(d1).toBe(d2);
  });

  it("does not expand placeholders that appear inside a variable's value", () => {
    expect(replace({ x: "${ a }" }, { a: "${ b }", b: "nope" })).toEqual({ x: "${ b }" });
  });
});

// B2: values were spliced into serialized JSON without escaping.
describe("replaceVariables: values are inserted as data, not as JSON text (B2)", () => {
  it("keeps double quotes in a value", () => {
    expect(replace({ body: { note: "Note: ${ t }" } }, { t: 'He said "hi"' })).toEqual({
      body: { note: 'Note: He said "hi"' },
    });
  });

  it("keeps backslashes in a value", () => {
    expect(replace({ body: { path: "${ p }" } }, { p: "C:\\dir\\new" })).toEqual({ body: { path: "C:\\dir\\new" } });
  });

  it("keeps newlines in a value", () => {
    expect(replace({ body: { text: "${ t }" } }, { t: "line1\nline2" })).toEqual({ body: { text: "line1\nline2" } });
  });

  it("cannot inject keys: a crafted value stays inside its own string", () => {
    const inj = '", "url": "http://localhost:5071/hijacked';
    const out = replace(
      { endpointDetails: { url: "${ base }/echo?x=${ inj }", method: "GET" } },
      { base: "http://localhost:5070", inj },
    );
    expect(out).toEqual({ endpointDetails: { url: `http://localhost:5070/echo?x=${inj}`, method: "GET" } });
  });

  it("keeps quotes in a value used in an object key", () => {
    expect(replace({ headers: { "${ h }": "v" } }, { h: 'X-"Q"' })).toEqual({ headers: { 'X-"Q"': "v" } });
  });
});

// B10: a typed random.number was regenerated at every occurrence; the README says it is fixed per test unit.
describe("replaceVariables: random.number is the same throughout a test unit", () => {
  it("gives typed and untyped random.number the same value", () => {
    const out = replace({
      a: "${ random.number : number }",
      b: "${ random.number : number }",
      c: "${ random.number }",
    });
    expect(typeof out.a).toBe("number");
    expect(out.b).toBe(out.a);
    expect(out.c).toBe(String(out.a));
  });
});

describe("requestTimeoutMs (B4)", () => {
  const endpoint = { method: "GET", url: "http://x", headers: {} };

  it("defaults to 30 seconds", () => {
    expect(requestTimeoutMs(endpoint, undefined)).toBe(30000);
  });

  it("uses testRunnerOptions.requestTimeoutMs", () => {
    expect(requestTimeoutMs(endpoint, { requestTimeoutMs: 5000 })).toBe(5000);
  });

  it("prefers endpointDetails.timeoutMs", () => {
    expect(requestTimeoutMs({ ...endpoint, timeoutMs: 100 }, { requestTimeoutMs: 5000 })).toBe(100);
  });
});

// S4: environment variables in test units.
describe("replaceVariables: ${ env.WITCHER_VAR_* } (S4)", () => {
  beforeEach(() => {
    process.env.WITCHER_VAR_TEST_KEY = "s3cret";
    process.env.WITCHER_VAR_TEST_PORT = "8080";
  });
  afterEach(() => {
    delete process.env.WITCHER_VAR_TEST_KEY;
    delete process.env.WITCHER_VAR_TEST_PORT;
  });

  it("substitutes environment variables, as text or as a typed value", () => {
    expect(
      replace(
        { headers: { "x-api-key": "${ env.WITCHER_VAR_TEST_KEY }" }, port: "${ env.WITCHER_VAR_TEST_PORT : number }" },
        {},
      ),
    ).toEqual({ headers: { "x-api-key": "s3cret" }, port: 8080 });
  });

  it("keeps an env reference inside a captured value as text, so a response cannot read the environment", () => {
    expect(replace({ url: "/x?q=${ captured }" }, { captured: "${ env.WITCHER_VAR_TEST_KEY }" })).toEqual({
      url: "/x?q=${ env.WITCHER_VAR_TEST_KEY }",
    });
  });
});

describe("replaceVariables: typed variables without spaces (B10)", () => {
  it("replaces ${n:number} and ${b:boolean} like the spaced form", () => {
    expect(replace({ n: "${n:number}", b: "${b:boolean}" }, { n: 5, b: true })).toEqual({ n: 5, b: true });
  });
});
