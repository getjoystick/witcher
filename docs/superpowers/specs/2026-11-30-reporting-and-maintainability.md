# Spec: machine-readable reports (F1), reporter layer (M5) and maintainability (M1–M4, M6)

Part of Witcher 0.4.0, on `release/0.4.0`. Source: the code review's F1 and M items.

## Goals

1. CI can show each test unit in its test tab (JUnit XML) or process results in scripts (JSON).
2. CI can tell "tests failed" (exit 1) from "Witcher could not run the tests" (exit 2).
3. Test failure reasons are recorded per test unit, so reports carry them.
4. One source of truth for config types and schemas, with published JSON Schemas for editor autocomplete.
5. One parser for assertion strings, shared by validation and evaluation.
6. No dependency from the service layer on the interactive CLI; no fragile imports; no lint warnings; no colour codes where colour is unwanted.

## Non-goals

- The GitHub job summary (`$GITHUB_STEP_SUMMARY`): belongs to witcher-action, deferred.
- `--quiet`, log levels, replacing every `console.*` call. Only failure messages and colour go through the new output module.
- Several reporters at once. One `--reporter` per run.
- Changing assertion syntax or semantics. M2 is a refactor: every existing assertion test passes unchanged.

## F1: reports

### CLI

Global options on the non-interactive CLI (both `local` and `joystick`):

| Option       | Values          | Meaning                                                                                                       |
| ------------ | --------------- | ------------------------------------------------------------------------------------------------------------- |
| `--reporter` | `junit`, `json` | Also write a report file in this format.                                                                      |
| `--output`   | path            | Where to write it. Required with `--reporter`; parent directories are created.                                |
| `--no-color` | flag            | No ANSI colour codes. Colour is also off when `NO_COLOR` is set (any non-empty value) or stdout is not a TTY. |

`--reporter` without `--output`, or `--output` without `--reporter`, is a usage error (exit 2).

### Report contents

The report is written at the end of every run that got past argument parsing: passed, failed, or stopped by a setup error. Written synchronously, so it is also written from the "exited before the run finished" exit handler.

Per test unit: name, the test units config it came from (`suite`, the config name without `.json`), status (`passed`, `failed`, `skipped`), duration in milliseconds (0 for skipped), and failure messages (every line the run printed as a failure for that test unit, in order, without emoji prefixes).

Run level: `startedAt` (ISO 8601 UTC), `durationMs`, `success`, and `error` (message) when Witcher could not run the tests.

All text in a report is passed through `redact()`: secrets never reach report files.

### JSON format

```json
{
  "tool": "witcher",
  "version": "0.4.0",
  "startedAt": "2026-11-30T07:54:41.000Z",
  "durationMs": 1234,
  "success": false,
  "error": null,
  "summary": { "total": 3, "passed": 1, "failed": 1, "skipped": 1 },
  "tests": [
    {
      "name": "Create widget",
      "suite": "testUnits",
      "status": "failed",
      "durationMs": 120,
      "failures": ["Assertion Failed for \"responseBody.name\": ..."]
    }
  ]
}
```

`version` is Witcher's package version. Keys appear in this order. `error` is `null` when the run completed.

### JUnit format

Compatible with the common GitHub test-report actions (dorny/test-reporter, mikepenz/action-junit-report) and GitLab:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="witcher" tests="3" failures="1" errors="0" skipped="1" time="1.234" timestamp="2026-11-30T07:54:41.000Z">
  <testsuite name="testUnits" tests="3" failures="1" errors="0" skipped="1" time="1.234">
    <testcase name="Create widget" classname="testUnits" time="0.120">
      <failure message="Assertion Failed for &quot;responseBody.name&quot;: ...">all failure lines, one per line</failure>
    </testcase>
    <testcase name="Delete widget" classname="testUnits" time="0.000"><skipped/></testcase>
  </testsuite>
</testsuites>
```

- One `<testsuite>` per test units config, in run order.
- `time` in seconds with 3 decimals.
- The `failure` `message` attribute is the first failure line; the element text is all lines joined with `\n`.
- A run that could not start or was stopped by a setup error has `errors="1"` and a `<testsuite name="witcher">` containing `<testcase name="Witcher setup" classname="witcher"><error message="...">...</error></testcase>`, after any test suites that ran.
- XML-escape `& < > " '`, and remove characters not allowed in XML 1.0 (control characters other than tab, LF, CR).

## Exit codes (breaking)

| Code | When                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | Every test unit that ran passed.                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 1    | At least one test unit failed.                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 2    | Witcher could not run the tests: CLI usage error (unknown command or option, missing argument, `--reporter`/`--output` mismatch), no Joystick API key, setup or secrets config could not be loaded or is invalid, test units configs could not be loaded or are invalid (including an unset `WITCHER_VAR_*` and a variable used before it is set), unsupported DBMS, DB connection failure, report file cannot be written, or the run exited before it finished. |

Interactive mode uses the same codes; Ctrl+C still exits 0.

A setup error is signalled with `WitcherSetupError` (`src/errors.mts`). Code that detects one of the conditions above throws it (or wraps the underlying error in it, keeping the message). The flow controller returns `{ outcome: "passed" | "failed" | "error", report }`; the CLI maps outcome to exit code.

## M5: output module

`src/output/` holds:

- `colors.mts`: `colorize(text, style)` and colour on/off (`setColorEnabled`, auto-detect from `NO_COLOR` and `process.stdout.isTTY`). Replaces the hard-coded ANSI codes.
- `testOutput.mts`: `fail(message)` prints the message with `console.error` (as today, same text) and records it, without its emoji prefix, against the current test unit. The flow controller starts and ends a test unit's recording. Every place that prints a test unit failure uses `fail()`.

## M1–M4, M6

- **M1:** `Option`, `Options` and `SecretConfigLoader` move to `src/models/options.mts`. `chooseConfig.mts` re-exports nothing; importers change their import. The services import nothing from `cli-interfaces`.
- **M2:** `src/assertions.mts` holds `parseAssertion` and `evaluateAssertion`. `validateAssertion` and `checkAssertion` in `helpers.mts` stay as thin wrappers with unchanged signatures and messages.
- **M3:** Config schemas are written once with TypeBox (`typebox` 1.x; fall back to `@sinclair/typebox` 0.34 only if 1.x cannot compile with Ajv 8). The config types in `models.mts` (`SetupConfigRaw`, `SecretsConfigRaw`, `TestUnitsConfigRaw`, `TestConfig`, `EndpointDetails`, `Assertion`, `TableToCheck`, `PathToVariableMap`, `DebugResponseOptions`, `TestRunnerOptions`, `DatabaseConnectionOptions`) become `Static<>` of the schemas, keeping their names. Setup, secrets and test units configs accept an optional root `"$schema"` string. `npm run schemas` writes `schemas/setup.schema.json`, `schemas/test-units.schema.json`, `schemas/secrets.schema.json`; a unit test fails if they are out of date; they ship in the npm package. The README shows how to point an editor at them.
- **M4:** no `"src/..."` imports (relative `.mjs` paths); `LocalLoader` no longer strips `.json` (the flow controller already does, anchored); remove dead code found on the way.
- **M6:** no ESLint warnings: `npm run lint` reports 0 problems.

## Documentation

README: reporters and `--output`, exit codes table, `--no-color`/`NO_COLOR`, schemas for editors. CHANGELOG: exit code 2 under Breaking; reporters, `--no-color`, schemas under Added.
