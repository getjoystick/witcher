import { type RunReport, summarize } from "./report.mjs";

// The JSON report: keys in the order the spec documents, 2-space indent, trailing newline.
export function toJsonReport(report: RunReport, version: string): string {
  const document = {
    tool: "witcher",
    version,
    startedAt: report.startedAt.toISOString(),
    durationMs: report.durationMs,
    success: report.success,
    error: report.error,
    summary: summarize(report.tests),
    tests: report.tests.map((test) => ({
      name: test.name,
      suite: test.suite,
      status: test.status,
      durationMs: test.durationMs,
      failures: test.failures,
    })),
  };
  return `${JSON.stringify(document, null, 2)}\n`;
}
