// F1: the outcome of a run, as written to --reporter files. Built by the runner; formatted by json.mts and junit.mts.

export type TestStatus = "passed" | "failed" | "skipped";

export type TestOutcome = {
  name: string;
  // The test units config the test came from (its name without .json).
  suite: string;
  status: TestStatus;
  // 0 for skipped tests.
  durationMs: number;
  // Every line printed as a failure for this test, in order, without emoji prefixes.
  failures: string[];
};

export type RunReport = {
  startedAt: Date;
  durationMs: number;
  success: boolean;
  // Set when Witcher could not run the tests (a setup error); null when the run completed.
  error: string | null;
  tests: TestOutcome[];
};

export type ReporterFormat = "junit" | "json";

export function summarize(tests: TestOutcome[]): { total: number; passed: number; failed: number; skipped: number } {
  const counts = { total: tests.length, passed: 0, failed: 0, skipped: 0 };
  for (const test of tests) {
    counts[test.status] += 1;
  }
  return counts;
}
