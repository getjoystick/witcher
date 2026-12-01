import { AxiosHeaders, AxiosResponse } from "axios";
import { FetchUtils } from "./helpers.mjs";

// Node lowercases response header names, and axios wraps them in AxiosHeaders.
const response = (data: unknown, headers: Record<string, string> = {}) =>
  ({ data, headers: new AxiosHeaders(headers), status: 200 }) as unknown as AxiosResponse;

const get = (res: AxiosResponse, path: string, assertPathExists = false) =>
  FetchUtils.getValueFromResponseAndPath(res, path, assertPathExists);

describe("getValueFromResponseAndPath: existing behaviour", () => {
  const res = response({ a: [{ b: 1 }], name: "n" }, { "x-custom": "v" });

  it("returns the whole body for responseBody", () => {
    expect(get(res, "responseBody")).toEqual({ a: [{ b: 1 }], name: "n" });
  });

  it.each(["responseBody.a[0].b", "responseBody.a.0.b"])("reads %s", (path) => {
    expect(get(res, path)).toBe(1);
  });

  it("returns undefined for a missing body path", () => {
    expect(get(res, "responseBody.nope")).toBeUndefined();
  });

  it("throws for a missing body path when the path must exist", () => {
    expect(() => get(res, "responseBody.nope", true)).toThrow("Value at path 'responseBody.nope' is undefined");
  });

  it("reads a header by its lower-case name", () => {
    expect(get(res, "responseHeader.x-custom")).toBe("v");
  });

  it("throws for a missing header when the path must exist", () => {
    expect(() => get(res, "responseHeader.x-missing", true)).toThrow("Response header 'x-missing' is not present.");
  });
});

// B3: lookups threw where they should report "no value", which aborted the whole run.
describe("getValueFromResponseAndPath: missing values are reported, not thrown (B3)", () => {
  const res = response({ a: null, list: [null] }, { "x-custom": "v" });

  it("reads a header regardless of case", () => {
    expect(get(res, "responseHeader.X-Custom")).toBe("v");
  });

  it("returns undefined for a missing header when the path need not exist", () => {
    expect(get(res, "responseHeader.x-missing")).toBeUndefined();
  });

  it.each(["responseBody.a.b", "responseBody.list[0].b"])(
    "returns undefined for %s, which passes through null",
    (path) => {
      expect(get(res, path)).toBeUndefined();
    },
  );

  it("throws for a path through null when the path must exist", () => {
    expect(() => get(res, "responseBody.a.b", true)).toThrow("Value at path 'responseBody.a.b' is undefined");
  });
});
