import fs from "node:fs";
import path from "node:path";
import { redact } from "../redaction.mjs";
import { toJsonReport } from "./json.mjs";
import { toJUnitXml } from "./junit.mjs";
import type { ReporterFormat, RunReport } from "./report.mjs";

// Every string in the report goes through redact(), so secrets never reach report files. Returns a copy.
function redactReport(report: RunReport): RunReport {
  return {
    ...report,
    error: report.error === null ? null : redact(report.error),
    tests: report.tests.map((test) => ({
      ...test,
      name: redact(test.name),
      suite: redact(test.suite),
      failures: test.failures.map(redact),
    })),
  };
}

// Writes the report synchronously (so it can also be written from an exit handler), creating parent directories.
// Throws when the file cannot be written; the caller reports the path and exits with code 2.
export function writeReportSync(report: RunReport, format: ReporterFormat, outputPath: string, version: string): void {
  const redacted = redactReport(report);
  const text = format === "junit" ? toJUnitXml(redacted) : toJsonReport(redacted, redact(version));
  fs.mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });
  fs.writeFileSync(outputPath, text, "utf8");
}
