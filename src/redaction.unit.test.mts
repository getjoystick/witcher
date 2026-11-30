import { jest } from "@jest/globals";
import { clearSecrets, installConsoleRedaction, isSensitiveHeader, redact, registerSecret } from "./redaction.mjs";

// S3: debug output printed request headers, response headers and bodies, and captured values in full, so API keys
// and tokens ended up in CI logs (which mask only registered GitHub secrets).
afterEach(() => {
  clearSecrets();
  jest.restoreAllMocks();
});

describe("redact (S3)", () => {
  it("replaces registered secrets, longest first", () => {
    registerSecret("abcd1234");
    registerSecret("abcd1234-long");
    expect(redact("a=abcd1234-long b=abcd1234 c=other")).toBe("a=[redacted] b=[redacted] c=other");
  });

  it("ignores values too short to be secrets, and non-text values", () => {
    registerSecret("abc");
    registerSecret(true);
    registerSecret(undefined);
    expect(redact("abc true")).toBe("abc true");
  });
});

describe("isSensitiveHeader (S3)", () => {
  it.each([
    "Authorization",
    "proxy-authorization",
    "Cookie",
    "set-cookie",
    "x-api-key",
    "X-Auth-Token",
    "api_key",
    "x-client-secret",
  ])("%s is sensitive", (name) => expect(isSensitiveHeader(name)).toBe(true));
  it.each(["content-type", "x-request-id", "etag"])("%s is not sensitive", (name) =>
    expect(isSensitiveHeader(name)).toBe(false),
  );
});

describe("installConsoleRedaction (S3)", () => {
  it("redacts secrets in text and objects passed to console methods, and can be removed", () => {
    const lines: string[] = [];
    const target = { log: (...args: unknown[]) => lines.push(args.join(" ")) } as unknown as Console;
    registerSecret("s3cret-value");
    const uninstall = installConsoleRedaction(target, ["log"]);

    target.log("key:", "s3cret-value");
    target.log({ headers: { "x-api-key": "s3cret-value" } });
    uninstall();
    target.log("s3cret-value");

    expect(lines[0]).toBe("key: [redacted]");
    expect(lines[1]).toContain("[redacted]");
    expect(lines[1]).not.toContain("s3cret-value");
    expect(lines[2]).toBe("s3cret-value");
  });
});

describe("registerSecret in GitHub Actions (S3)", () => {
  it("asks GitHub Actions to mask the value in the rest of the log", () => {
    const writes: string[] = [];
    jest.spyOn(process.stdout, "write").mockImplementation((chunk: string | Uint8Array) => {
      writes.push(String(chunk));
      return true;
    });
    registerSecret("masked-value", { GITHUB_ACTIONS: "true" });
    registerSecret("masked-value", { GITHUB_ACTIONS: "true" });
    registerSecret("not-masked", {});
    expect(writes).toEqual(["::add-mask::masked-value\n"]);
  });
});
