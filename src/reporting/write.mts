import fs from "node:fs";
import path from "node:path";
import { stripAnsi } from "../output/colors.mjs";
import { redact } from "../redaction.mjs";
import { toJsonReport } from "./json.mjs";
import { toJUnitXml } from "./junit.mjs";
import type { ReporterFormat, RunReport } from "./report.mjs";

// Secrets are redacted and colour codes removed from every string, so report files hold neither. Returns a copy.
const sanitizeForReport = (text: string): string => redact(stripAnsi(text));

function redactReport(report: RunReport): RunReport {
  return {
    ...report,
    error: report.error === null ? null : sanitizeForReport(report.error),
    tests: report.tests.map((test) => ({
      ...test,
      name: sanitizeForReport(test.name),
      suite: sanitizeForReport(test.suite),
      failures: test.failures.map(sanitizeForReport),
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
