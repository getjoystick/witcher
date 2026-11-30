import { type RunReport, type TestOutcome, summarize } from "./report.mjs";

// The JUnit XML report, in the shape read by dorny/test-reporter, mikepenz/action-junit-report and GitLab:
// one <testsuite> per test units config in run order, and a "Witcher setup" error test case when the run could not
// start or was stopped by a setup error. Written by hand: the format is small and needs only escaping.

const SETUP_SUITE = "witcher";
const SETUP_TESTCASE = "Witcher setup";

// Characters outside XML 1.0's Char production: control characters other than tab, LF and CR, lone surrogates,
// U+FFFE and U+FFFF. A document containing them is not well-formed, so they are removed.
const INVALID_XML_CHARS = /[^\t\n\r -퟿-�\u{10000}-\u{10FFFF}]/gu;

const ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
  // Kept as references: parsers normalise a literal CR (and, in attributes, tab and newline) to other whitespace.
  "\r": "&#13;",
  "\t": "&#9;",
  "\n": "&#10;",
};

function escapeText(value: string): string {
  return value.replace(INVALID_XML_CHARS, "").replace(/[&<>"'\r]/g, (char) => ENTITIES[char]);
}

function escapeAttribute(value: string): string {
  return value.replace(INVALID_XML_CHARS, "").replace(/[&<>"'\r\t\n]/g, (char) => ENTITIES[char]);
}

function seconds(ms: number): string {
  return (Math.max(0, ms) / 1000).toFixed(3);
}

function attributes(values: Record<string, string | number>): string {
  return Object.entries(values)
    .map(([name, value]) => `${name}="${escapeAttribute(String(value))}"`)
    .join(" ");
}

function testcase(test: TestOutcome): string {
  const open = `<testcase ${attributes({ name: test.name, classname: test.suite, time: seconds(test.durationMs) })}`;
  if (test.status === "skipped") {
    return `    ${open}><skipped/></testcase>`;
  }
  if (test.status === "passed") {
    return `    ${open}/>`;
  }
  const message = attributes({ message: test.failures[0] ?? "" });
  if (test.failures.length === 0) {
    return `    ${open}><failure ${message}/></testcase>`;
  }
  return [
    `    ${open}>`,
    `      <failure ${message}>${escapeText(test.failures.join("\n"))}</failure>`,
    `    </testcase>`,
  ].join("\n");
}

function suiteCounts(tests: TestOutcome[], errors: number, durationMs: number) {
  const { total, failed, skipped } = summarize(tests);
  return { tests: total + errors, failures: failed, errors, skipped, time: seconds(durationMs) };
}

export function toJUnitXml(report: RunReport): string {
  // Group by suite, keeping the order in which suites first appear (the run order).
  const suites = new Map<string, TestOutcome[]>();
  for (const test of report.tests) {
    const tests = suites.get(test.suite) ?? [];
    tests.push(test);
    suites.set(test.suite, tests);
  }

  const errors = report.error === null ? 0 : 1;
  const lines = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<testsuites ${attributes({
      name: SETUP_SUITE,
      ...suiteCounts(report.tests, errors, report.durationMs),
      timestamp: report.startedAt.toISOString(),
    })}>`,
  ];
  for (const [name, tests] of suites) {
    const durationMs = tests.reduce((sum, test) => sum + test.durationMs, 0);
    lines.push(`  <testsuite ${attributes({ name, ...suiteCounts(tests, 0, durationMs) })}>`);
    lines.push(...tests.map(testcase));
    lines.push(`  </testsuite>`);
  }
  if (report.error !== null) {
    lines.push(`  <testsuite ${attributes({ name: SETUP_SUITE, ...suiteCounts([], 1, 0) })}>`);
    lines.push(`    <testcase ${attributes({ name: SETUP_TESTCASE, classname: SETUP_SUITE, time: seconds(0) })}>`);
    lines.push(`      <error ${attributes({ message: report.error })}>${escapeText(report.error)}</error>`);
    lines.push(`    </testcase>`);
    lines.push(`  </testsuite>`);
  }
  lines.push(`</testsuites>`);
  return `${lines.join("\n")}\n`;
}
