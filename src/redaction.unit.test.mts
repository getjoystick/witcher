import util from "node:util";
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

  it("ignores values shorter than 8 characters (ordinary words such as test or prod), and non-text values", () => {
    registerSecret("abc");
    registerSecret("Success");
    registerSecret(true);
    registerSecret(undefined);
    expect(redact("abc Success true")).toBe("abc Success true");
  });

  it("registers a Buffer (a bytea or binary column) by its text, as ${ var } substitution prints it", () => {
    registerSecret(Buffer.from("buffer-secret-123"));
    expect(redact(`url?key=${String(Buffer.from("buffer-secret-123"))}`)).toBe("url?key=[redacted]");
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

describe("registerSecret output (S3)", () => {
  // ::add-mask::<value> would itself print the secret wherever stdout is redirected to a file instead of being
  // read by the runner, so Witcher never writes the value anywhere.
  it("never writes the value, also in GitHub Actions", () => {
    const writes: string[] = [];
    jest.spyOn(process.stdout, "write").mockImplementation((chunk: string | Uint8Array) => {
      writes.push(String(chunk));
      return true;
    });
    process.env.GITHUB_ACTIONS = "true";
    registerSecret("masked-value");
    delete process.env.GITHUB_ACTIONS;
    expect(writes.join("")).not.toContain("masked-value");
  });
});

describe("registerSecret (review c2)", () => {
  it("registers every string and number, however deeply nested", () => {
    registerSecret({ a: "first-secret-1", b: { c: ["second-secret-2", 123456789] }, d: true, e: null });
    expect(redact("first-secret-1 second-secret-2 123456789 true")).toBe("[redacted] [redacted] [redacted] true");
  });
});

// Copilot review on PR #12: secrets with quotes, backslashes or newlines appear escaped in formatted output.
describe("redact escaped forms", () => {
  const secret = "pa\"ss\\wo\nrd'1234";
  beforeEach(() => registerSecret(secret));

  it("redacts a secret as util.inspect escapes it (object logging)", () => {
    const text = util.inspect({ value: secret });
    expect(text).not.toBe(util.inspect({ value: "x" })); // sanity: the secret is escaped in there
    expect(redact(text)).toContain("[redacted]");
    expect(redact(text)).not.toMatch(/wo\\nrd|pa"ss|pa\\"ss/);
  });

  it("redacts a secret as JSON.stringify escapes it (assertion messages, reports)", () => {
    const text = `Responded with ${JSON.stringify(secret)} (string).`;
    expect(redact(text)).toBe('Responded with "[redacted]" (string).');
  });
});
