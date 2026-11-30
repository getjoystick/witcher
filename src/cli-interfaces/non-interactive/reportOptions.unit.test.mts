import { jest } from "@jest/globals";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EXITED_EARLY_MESSAGE, tryWriteReport, resolveReportOptions, writeReport } from "./reportOptions.mjs";
import { WitcherSetupError } from "../../errors.mjs";
import { RunReport } from "../../reporting/report.mjs";
import { WITCHER_VERSION } from "../../version.mjs";

const report: RunReport = {
  startedAt: new Date("2026-11-30T07:54:41.000Z"),
  durationMs: 5,
  success: true,
  error: null,
  tests: [{ name: "t", suite: "units", status: "passed", durationMs: 5, failures: [] }],
};

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "witcher-cli-report-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("resolveReportOptions", () => {
  it("is undefined without --reporter and --output", () => {
    expect(resolveReportOptions({})).toBeUndefined();
  });

  it("returns the format and path", () => {
    expect(resolveReportOptions({ reporter: "junit", output: "r/w.xml" })).toEqual({
      format: "junit",
      outputPath: "r/w.xml",
    });
  });

  it.each([[{ reporter: "json" }], [{ output: "w.json" }], [{ reporter: "json", output: "" }]])(
    "refuses %j: --reporter and --output go together",
    (args) => {
      expect(() => resolveReportOptions(args)).toThrow(WitcherSetupError);
      expect(() => resolveReportOptions(args)).toThrow(/--reporter and --output/);
    },
  );
});

describe("writeReport", () => {
  it("writes the report with Witcher's version", () => {
    const out = path.join(dir, "nested", "w.json");
    writeReport(report, { format: "json", outputPath: out });
    expect(JSON.parse(fs.readFileSync(out, "utf8")).version).toBe(WITCHER_VERSION);
  });

  it("fails as a setup error naming the path when the file cannot be written", () => {
    const blocker = path.join(dir, "file");
    fs.writeFileSync(blocker, "");
    const out = path.join(blocker, "w.json");
    expect(() => writeReport(report, { format: "json", outputPath: out })).toThrow(WitcherSetupError);
    expect(() => writeReport(report, { format: "json", outputPath: out })).toThrow(out);
  });
});

describe("tryWriteReport", () => {
  it("writes the partial report with the exited-early error", () => {
    const out = path.join(dir, "w.json");
    tryWriteReport(() => ({ ...report, success: false, error: EXITED_EARLY_MESSAGE }), {
      format: "json",
      outputPath: out,
    });
    const written = JSON.parse(fs.readFileSync(out, "utf8"));
    expect(written.error).toBe("Witcher exited before the test run finished: a request never completed or failed.");
    expect(written.tests).toHaveLength(1);
  });

  it("never throws: returns false (and prints why) when the report cannot be written", () => {
    const errors: unknown[] = [];
    jest.spyOn(console, "error").mockImplementation((m: unknown) => void errors.push(m));
    expect(tryWriteReport(() => report, { format: "json", outputPath: path.join(dir) })).toBe(false);
    expect(String(errors[0])).toMatch(/^Error: Could not write the report to /);
    jest.restoreAllMocks();
  });

  it("returns true when written", () => {
    expect(tryWriteReport(() => report, { format: "json", outputPath: path.join(dir, "ok.json") })).toBe(true);
  });
});

describe("WITCHER_VERSION", () => {
  it("is package.json's version", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8"));
    expect(WITCHER_VERSION).toBe(pkg.version);
  });
});
