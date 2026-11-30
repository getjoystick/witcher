import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { clearSecrets, registerSecret } from "../redaction.mjs";
import { toJsonReport } from "./json.mjs";
import { toJUnitXml } from "./junit.mjs";
import { type RunReport, summarize } from "./report.mjs";
import { writeReportSync } from "./write.mjs";

// F1: JUnit and JSON report files for CI.
const STARTED_AT = new Date("2026-11-30T07:54:41.000Z");

function fixture(): RunReport {
  return {
    startedAt: STARTED_AT,
    durationMs: 1234,
    success: false,
    error: null,
    tests: [
      { name: "List widgets", suite: "testUnits", status: "passed", durationMs: 45, failures: [] },
      {
        name: "Create widget",
        suite: "testUnits",
        status: "failed",
        durationMs: 120,
        failures: ['Assertion Failed for "responseBody.name": expected a', "Status code 500 is not 201"],
      },
      { name: "Delete widget", suite: "cleanup", status: "skipped", durationMs: 0, failures: [] },
    ],
  };
}

function setupErrorFixture(): RunReport {
  return {
    startedAt: STARTED_AT,
    durationMs: 5,
    success: false,
    error: 'Environment variable "WITCHER_VAR_X" is not set.',
    tests: [],
  };
}

// The attribute value of the first match of `<tag ... attr="value"`.
function attribute(xml: string, tag: string, attr: string): string | undefined {
  const match = new RegExp(`<${tag}\\b[^>]*?\\s${attr}="([^"]*)"`).exec(xml);
  return match?.[1];
}

describe("summarize", () => {
  it("counts tests by status", () => {
    expect(summarize(fixture().tests)).toEqual({ total: 3, passed: 1, failed: 1, skipped: 1 });
    expect(summarize([])).toEqual({ total: 0, passed: 0, failed: 0, skipped: 0 });
  });
});

describe("toJsonReport", () => {
  it("produces the spec shape, key order and summary", () => {
    const text = toJsonReport(fixture(), "0.4.0");
    expect(text.endsWith("}\n")).toBe(true);
    expect(text).toContain('\n  "tool": "witcher",');
    const parsed = JSON.parse(text);
    expect(Object.keys(parsed)).toEqual([
      "tool",
      "version",
      "startedAt",
      "durationMs",
      "success",
      "error",
      "summary",
      "tests",
    ]);
    expect(parsed).toEqual({
      tool: "witcher",
      version: "0.4.0",
      startedAt: "2026-11-30T07:54:41.000Z",
      durationMs: 1234,
      success: false,
      error: null,
      summary: { total: 3, passed: 1, failed: 1, skipped: 1 },
      tests: fixture().tests,
    });
    expect(Object.keys(parsed.summary)).toEqual(["total", "passed", "failed", "skipped"]);
    expect(Object.keys(parsed.tests[1])).toEqual(["name", "suite", "status", "durationMs", "failures"]);
  });

  it("includes the setup error", () => {
    const parsed = JSON.parse(toJsonReport(setupErrorFixture(), "0.4.0"));
    expect(parsed.error).toBe('Environment variable "WITCHER_VAR_X" is not set.');
    expect(parsed.summary).toEqual({ total: 0, passed: 0, failed: 0, skipped: 0 });
    expect(parsed.tests).toEqual([]);
  });
});

describe("toJUnitXml", () => {
  it("produces the spec shape", () => {
    const xml = toJUnitXml(fixture());
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<testsuites name="witcher" ')).toBe(true);
    expect(xml).toContain(
      '<testsuites name="witcher" tests="3" failures="1" errors="0" skipped="1" time="1.234" timestamp="2026-11-30T07:54:41.000Z">',
    );
    expect(xml.endsWith("</testsuites>\n")).toBe(true);

    const suites = [...xml.matchAll(/<testsuite name="([^"]*)"/g)].map((match) => match[1]);
    expect(suites).toEqual(["testUnits", "cleanup"]);
    expect(xml).toContain('<testsuite name="testUnits" tests="2" failures="1" errors="0" skipped="0" time="0.165">');
    expect(xml).toContain('<testsuite name="cleanup" tests="1" failures="0" errors="0" skipped="1" time="0.000">');

    expect(xml).toContain('<testcase name="List widgets" classname="testUnits" time="0.045"/>');
    expect(xml).toContain(
      '<testcase name="Create widget" classname="testUnits" time="0.120">\n' +
        '      <failure message="Assertion Failed for &quot;responseBody.name&quot;: expected a">' +
        "Assertion Failed for &quot;responseBody.name&quot;: expected a\nStatus code 500 is not 201</failure>\n" +
        "    </testcase>",
    );
    expect(xml).toContain('<testcase name="Delete widget" classname="cleanup" time="0.000"><skipped/></testcase>');
    expect(xml).not.toContain("Witcher setup");
  });

  it("adds a Witcher setup error test case after the suites that ran", () => {
    const xml = toJUnitXml(setupErrorFixture());
    expect(attribute(xml, "testsuites", "errors")).toBe("1");
    expect(attribute(xml, "testsuites", "tests")).toBe("1");
    expect(xml).toContain(
      '<testsuite name="witcher" tests="1" failures="0" errors="1" skipped="0" time="0.000">\n' +
        '    <testcase name="Witcher setup" classname="witcher" time="0.000">\n' +
        '      <error message="Environment variable &quot;WITCHER_VAR_X&quot; is not set.">' +
        "Environment variable &quot;WITCHER_VAR_X&quot; is not set.</error>\n" +
        "    </testcase>\n" +
        "  </testsuite>",
    );

    const partial = toJUnitXml({ ...fixture(), error: "Database connection failed" });
    expect(attribute(partial, "testsuites", "tests")).toBe("4");
    expect(attribute(partial, "testsuites", "errors")).toBe("1");
    const suites = [...partial.matchAll(/<testsuite name="([^"]*)"/g)].map((match) => match[1]);
    expect(suites).toEqual(["testUnits", "cleanup", "witcher"]);
  });

  it("escapes and strips invalid XML characters", () => {
    const name = "a & <b> \"c\" 'd' \u0001 ✅";
    const xml = toJUnitXml({
      ...fixture(),
      tests: [
        {
          name,
          suite: "s & <t>",
          status: "failed",
          durationMs: 1,
          failures: [`${name}\u0000\u001b[31m`, "tab\tand\r\nnewline ￾ \uD800 😀"],
        },
      ],
    });
    const escaped = "a &amp; &lt;b&gt; &quot;c&quot; &apos;d&apos;  ✅";
    expect(attribute(xml, "testcase", "name")).toBe(escaped);
    expect(attribute(xml, "testcase", "classname")).toBe("s &amp; &lt;t&gt;");
    expect(attribute(xml, "failure", "message")).toBe(`${escaped}[31m`);
    // A carriage return is kept as a character reference (parsers would normalise a literal CR LF to LF).
    expect(xml).toContain(`>${escaped}[31m\ntab\tand&#13;\nnewline   😀</failure>`);
    // Nothing outside XML 1.0's Char production remains.
    expect(xml).not.toMatch(/[^\t\n\r -퟿-�\u{10000}-\u{10FFFF}]/u);
    // Only the five predefined entities (and character references) appear.
    expect(xml.match(/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;)/g)).toBeNull();
  });

  it("writes a failed test with no failure lines as a failure", () => {
    const xml = toJUnitXml({
      ...fixture(),
      tests: [{ name: "t", suite: "s", status: "failed", durationMs: 1500, failures: [] }],
    });
    expect(xml).toContain('<testcase name="t" classname="s" time="1.500"><failure message=""/></testcase>');
  });
});

describe("writeReportSync", () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "witcher-report-"));
  });

  afterEach(() => {
    clearSecrets();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("removes colour codes from every string", () => {
    const out = path.join(dir, "colour.json");
    writeReportSync(
      {
        startedAt: new Date("2026-11-30T07:54:41.000Z"),
        durationMs: 1,
        success: false,
        error: "Got \x1b[31mred\x1b[0m",
        tests: [{ name: "t", suite: "s", status: "failed", durationMs: 1, failures: ["Got \x1b[36;1m503\x1b[0m"] }],
      },
      "json",
      out,
      "0.4.0",
    );
    const text = fs.readFileSync(out, "utf8");
    expect(text).not.toMatch(/\\u001b|\[36;1m|\[0m|\[31m/);
    expect(JSON.parse(text).tests[0].failures).toEqual(["Got 503"]);
  });

  it("redacts secrets in every string", () => {
    const secret = "s3cret-value-123";
    registerSecret(secret);
    const report = fixture();
    report.error = `setup used ${secret}`;
    report.tests[0].name = `GET /widgets?key=${secret}`;
    report.tests[0].suite = `suite-${secret}`;
    report.tests[1].failures = [`Expected ${secret} to equal x`, `second ${secret}`];

    for (const format of ["junit", "json"] as const) {
      const file = path.join(dir, `report.${format}`);
      writeReportSync(report, format, file, "0.4.0");
      const text = fs.readFileSync(file, "utf8");
      expect(text).not.toContain(secret);
      expect(text).toContain("[redacted]");
      expect(text).toContain("GET /widgets?key=[redacted]");
      expect(text).toContain("second [redacted]");
      expect(text).toContain("setup used [redacted]");
    }
    // The caller's report is left as it was.
    expect(report.tests[0].name).toContain(secret);
  });

  it("creates missing parent directories", () => {
    const file = path.join(dir, "a", "b", "report.xml");
    writeReportSync(fixture(), "junit", file, "0.4.0");
    expect(fs.readFileSync(file, "utf8")).toBe(toJUnitXml(fixture()));

    const jsonFile = path.join(dir, "c", "report.json");
    writeReportSync(fixture(), "json", jsonFile, "0.4.0");
    expect(fs.readFileSync(jsonFile, "utf8")).toBe(toJsonReport(fixture(), "0.4.0"));
  });

  it("throws for a path whose parent is a file", () => {
    const parent = path.join(dir, "file");
    fs.writeFileSync(parent, "x");
    expect(() => writeReportSync(fixture(), "json", path.join(parent, "report.json"), "0.4.0")).toThrow();
    expect(() => writeReportSync(fixture(), "junit", path.join(parent, "sub", "report.xml"), "0.4.0")).toThrow();
  });
});
