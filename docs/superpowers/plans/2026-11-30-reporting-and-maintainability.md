# Reporting (F1, M5) and Maintainability (M1–M4, M6) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** JUnit/JSON reports and exit code 2 for setup errors, built on a small output layer, plus the maintainability cleanups.

**Architecture:** Wave 1 runs four independent tasks in parallel git worktrees (cleanups, TypeBox schemas, assertion parser, report formatters). Wave 2 runs sequentially on the merged result: setup errors and exit codes, per-test failure recording, then CLI wiring, CI and docs.

**Tech Stack:** Node ESM TypeScript (`.mts`, imports with `.mjs` extensions), jest 29 via ts-jest `default-esm` (`npm run test:unit`), yargs 18, Ajv 8, `typebox` 1.x (new), axios.

**Spec:** `docs/superpowers/specs/2026-11-30-reporting-and-maintainability.md`

## Global Constraints

- Work on top of `release/0.4.0`. Never push. Never touch `~/.witcher` (mock `node:os` homedir in tests; Jest's `process.env.HOME` does not reach `os.homedir()`).
- TDD: a failing test before each production change; watch it fail for the right reason.
- Before every commit: `npm run lint && npm run test:unit && npm run build` all pass. `npm run lint` is ESLint + Prettier; run `npx prettier --write <files>` first.
- Relative imports with `.mjs` extensions; no `"src/..."` imports.
- Do not edit `CHANGELOG.md` or `readme.md` unless your task says so (the lead merges these).
- Keep every existing test passing unchanged unless your task says otherwise.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Output text that users already see stays the same unless the spec changes it.
- Stay inside your task's file list. If you need to change another file, stop and report instead. No fixed ports (listen on port 0), no Docker, no pushes.
- In zsh, quote globs: `grep -rn "x" src --include='*.mts'`.
- Report at the end: branch name, commits, unit test count, any deviation from the Interfaces blocks, and anything you left undone.

## Review Focus

1. A secret (a `WITCHER_VAR_*` value or a `sensitive` variable) inside a failure message must not reach a report file → Task 4 test `redacts secrets in every string`.
2. Test names and messages with `& < > " '`, emoji, or control characters must produce well-formed XML → Task 4 test `escapes and strips invalid XML characters`.
3. `--output` in a directory that does not exist is created; an unwritable path fails with exit 2 and a message naming the path → Task 7 tests.
4. A run that never finishes (hang guard) still writes the report, with `error` set → Task 7 test on the exit handler.
5. Two test units with the same name in different configs stay distinct in reports (by `suite`), and stop-on-failure lists skipped tests with their suite → Task 6 test.

---

## Wave 1 (parallel, one worktree per task)

### Task 1: Cleanups (M1, M4, M6) and colour helper

**Files:**

- Create: `src/models/options.mts`, `src/output/colors.mts`, `src/output/colors.unit.test.mts`
- Modify: `src/cli-interfaces/interactive/chooseConfig.mts` (move `Option`, `Options`, `SecretConfigLoader` out), every importer of them (`grep -rn chooseConfig src`), `src/cli-interfaces/non-interactive/runner.mts:10`, `src/services/config/loaderInterface.mts:1`, `src/services/config/{local,joystick,secrets}/loader.mts` (relative imports), `src/services/config/local/loader.mts:37` (drop the `.json` strip), `src/services/testRunnerService.mts:~200` (ANSI → `colorize`), `src/services/db/postgres.mts:68-73` and `src/helpers.mts:33,115,181` (`any` → precise types).
- Do NOT touch `src/helpers.mts` below the `validateAssertion` definition (Task 3 owns it) or `src/models/models.mts` (Task 2 owns it).

**Interfaces:**

- Produces `src/models/options.mts`: `Option` (same members and values as today), `Options`, `SecretConfigLoader` (same definitions).
- Produces `src/output/colors.mts`:
  - `export type ColorStyle = "highlight" | "success" | "failure";` (`highlight` = `\x1b[36;1m`, `success` = `\x1b[32m`, `failure` = `\x1b[31m`, reset `\x1b[0m`)
  - `export function colorize(text: string, style: ColorStyle): string` — returns `text` unchanged when colour is off.
  - `export function setColorEnabled(enabled: boolean): void`, `export function isColorEnabled(): boolean`
  - `export function detectColorSupport(env: Record<string, string | undefined>, stdoutIsTTY: boolean | undefined): boolean` — false if `env.NO_COLOR` is non-empty or `stdoutIsTTY !== true`. Default state = `detectColorSupport(process.env, process.stdout.isTTY)`.

- [ ] **Step 1:** Tests in `colors.unit.test.mts`: `colorize("503","highlight")` is `"\x1b[36;1m503\x1b[0m"` when enabled and `"503"` when disabled; `detectColorSupport({NO_COLOR:"1"}, true) === false`; `detectColorSupport({NO_COLOR:""}, true) === true`; `detectColorSupport({}, false) === false`; `detectColorSupport({}, undefined) === false`. Run, see them fail (module missing), implement, see them pass.
- [ ] **Step 2:** Replace the hard-coded ANSI in `testRunnerService.mts` with `colorize(String(status), "highlight")`. Existing tests stay green (their console output is not a TTY, so no codes — update no assertions unless one checks the codes; report it if so).
- [ ] **Step 3:** M1: move the three exports to `src/models/options.mts`, update importers. Verify: `grep -rn "cli-interfaces" src/services` prints nothing.
- [ ] **Step 4:** M4 (verified premise: `LocalLoader.loadTestUnitsConfigs` is called only by the flow controller, which already strips a trailing `.json`): relative imports instead of `"src/..."` (verify `grep -rn '"src/' src` prints nothing); remove `LocalLoader`'s unanchored `.replace(".json", "")` — first add a test in `src/services/config/local/loader.unit.test.mts` that `loadTestUnitsConfigs(["my.jsonfile"])` reads `my.jsonfile.json` (fails today: the strip breaks the name), using a temp dir.
- [ ] **Step 5:** M6: replace the 6 `any`s outside Task 3's region (`postgres.mts:68,70,73`, `helpers.mts:33,115,181`; the other 3 belong to Task 3) with precise types. Type-only changes: no runtime behaviour change in `postgres.mts` (the lead runs the DB integration tests after merging) (`unknown` + narrowing, `pg` row types). Verify `npx eslint src/services/db src/helpers.mts` shows only the Task 3 lines (379, 420, 464 today).
- [ ] **Step 6:** Commit (one or two commits).

### Task 2: Config schemas from one source (M3)

**Files:**

- Create: `src/services/config/validators/schemas.mts`, `scripts/generate-schemas.mts`, `schemas/setup.schema.json`, `schemas/test-units.schema.json`, `schemas/secrets.schema.json`, `src/services/config/validators/schemas.unit.test.mts`
- Modify: `src/models/models.mts` (config types become `Static<>`), `src/services/config/validators/{setupConfig,secretsConfig,shared,testConfig}.mts` (schema objects only — keep `validateConfigsAndExtractTestSet` and the validate* helpers in `testConfig.mts` untouched), `package.json` (`typebox` dependency, `"schemas": "tsx scripts/generate-schemas.mts"`, add `"schemas"` to `files`), `readme.md` (new subsection "Editor autocompletion" under "Notes and Details").

**Interfaces:**

- Produces in `schemas.mts`: `SetupConfigSchema`, `SecretsConfigSchema`, `TestUnitsConfigSchema`, `TestConfigSchema`, `DatabaseConnectionOptionsSchema` (TypeBox `TSchema`s).
- Keeps every existing export name and kind: `setupConfig.mts` default export (Ajv validate fn) and `InvalidSetupConfigError`; `secretsConfigValidator`; `databaseConnectionOptionsValidator` and `formatValidationError` in `shared.mts`; `testUnitsConfigValidator`, `validateConfigsAndExtractTestSet`.
- Keeps every type name in `models.mts`; non-config types (`ParsedValue`, `TestRunVariables`, `StandardizedDatabaseConnectionOptions`, …) stay hand-written.

- [ ] **Step 0: Characterize first.** Before changing any schema, add `src/services/config/validators/schemaCharacterization.unit.test.mts`: table-driven accept/reject cases against the _current_ validators for each config kind and each level — required fields, minimums (`waitForMs`, `timeoutMs`, `requestTimeoutMs`, `statusCode`), types, unknown keys at every object level (root, `endpointDetails`, `validation`, `tablesToCheck[]`, `rowChecks[]`, `variablesToSet[]`, `assertions[]`, `testRunnerOptions`, `debugResponseOptions`, `databaseConnectionOptions` incl. `ssl`/certificate rules), and the `rowChecks` rule that `columnChecks` or `rowCountAssertion` is required. Run green, commit. "Done" for this task means these cases accept and reject exactly as before; emitted keywords may differ (TypeBox unions emit `anyOf`, not `oneOf`; use `Type.Unsafe` or raw schema fragments where TypeBox has no native form).
- [ ] **Step 1:** Tests in `schemas.unit.test.mts`: (a) each committed `schemas/*.json` deep-equals the JSON generated from its TypeBox schema (fails until generated); (b) setup, secrets and test units configs accept `"$schema": "./node_modules/witcher/schemas/setup.schema.json"` at the root and still reject other unknown root keys; (c) `$schema` must be a string. Run, see failures.
- [ ] **Step 2:** Write the TypeBox schemas, accepting and rejecting exactly what today's schemas do (Step 0 cases and all existing validator tests pass unchanged, including `readme.unit.test.mts`). Derive the types with `Static<>`. If `typebox` 1.x output does not compile with Ajv 8 strict mode, use `@sinclair/typebox` 0.34 and say why in the commit message.
- [ ] **Step 3:** `scripts/generate-schemas.mts` writes the three files (2-space JSON, trailing newline, a `$id`/`title` per schema); run `npm run schemas`; tests pass; `npx tsc --noEmit -p .` passes. `Static<>` types may differ from the hand-written ones (e.g. `headers` optional, `initialTestRunVariables` values `unknown`): fix the code that uses them with minimal, behaviour-preserving changes (outside your file list is allowed for these type fixes only), and list every type change and every file touched for it in your report.
- [ ] **Step 4:** README subsection: add `"$schema": "./node_modules/witcher/schemas/test-units.schema.json"` (and setup) to get autocompletion and validation in VS Code and JetBrains; mention `npx witcher` users can point at the file on unpkg. Keep the README JSONC test green.
- [ ] **Step 5:** `npm pack --dry-run` lists the three schema files. Commit.

### Task 3: One assertion parser (M2)

**Files:**

- Create: `src/assertions.mts`, `src/assertions.unit.test.mts`
- Modify: `src/helpers.mts` from `validateAssertion` to the end of the comparison helpers (move parsing/evaluation into `assertions.mts`; leave thin wrappers).

**Interfaces:**

- Produces in `src/assertions.mts`:
  - `export type Operator = "=" | "!=" | "<" | ">" | "<=" | ">=";`
  - `export type ParsedAssertion = { kind: "exists" } | { kind: "length"; operator: Operator; expected: number } | { kind: "typeof"; expected: string } | { kind: "value"; operator: Operator; expected: ParsedValue };`
  - `export function parseAssertion(path: string, assertion: string): ParsedAssertion` — throws the same `Error` messages `validateAssertion` throws today.
  - `export type AssertionResult = { pass: true } | { pass: false; message: string };`
  - `export function evaluateAssertion(path: string, value: unknown, parsed: ParsedAssertion): AssertionResult` — `message` is exactly the line `checkAssertion` prints today for that failure (including the `🛂 ❌ Assertion Failed for "<path>":` prefix). Prints nothing.
- Keeps in `helpers.mts`, same signatures and behaviour: `validateAssertion(path, assertion): void` = `parseAssertion`; `checkAssertion(path, value, assertion, printErrorMessage): boolean` = parse + evaluate + `console.error(message)` when `printErrorMessage`.

- [ ] **Step 1:** Tests in `assertions.unit.test.mts`: `parseAssertion("p","exists")` → `{kind:"exists"}`; `"length >= 2"` → `{kind:"length",operator:">=",expected:2}`; `"typeof array"` → `{kind:"typeof",expected:"array"}`; `"value = 'a b'"` → `{kind:"value",operator:"=",expected:"a b"}`; `"value >= 5"` expected `5` (number); `"value > true"` throws `/not comparable/`; `"bogus"` throws `/is not valid/`; `evaluateAssertion("p", 3, parseAssertion("p","value >= 5"))` → `{pass:false, message: <today's exact text>}` (copy the text from the current `checkOperationForPath`); `evaluateAssertion` never calls `console.*` (spy). Run, see failures.
- [ ] **Step 2:** Implement; make the `helpers.mts` functions wrappers. All 75 cases in `src/helpers.unit.test.mts` and the rest of the suite pass unchanged.
- [ ] **Step 3:** No `any` left in the moved code (`npx eslint src/assertions.mts src/helpers.mts` — 0 warnings from your region). Commit.

### Task 4: Report model and formatters (F1, pure)

**Files:**

- Create: `src/reporting/report.mts`, `src/reporting/json.mts`, `src/reporting/junit.mts`, `src/reporting/write.mts`, `src/reporting/reporting.unit.test.mts`
- Nothing else.

**Interfaces:**

- Produces `src/reporting/report.mts`:
  - `export type TestStatus = "passed" | "failed" | "skipped";`
  - `export type TestOutcome = { name: string; suite: string; status: TestStatus; durationMs: number; failures: string[] };`
  - `export type RunReport = { startedAt: Date; durationMs: number; success: boolean; error: string | null; tests: TestOutcome[] };`
  - `export type ReporterFormat = "junit" | "json";`
  - `export function summarize(tests: TestOutcome[]): { total: number; passed: number; failed: number; skipped: number }`
- Produces `json.mts`: `export function toJsonReport(report: RunReport, version: string): string` — the spec's JSON shape and key order, 2-space indent, trailing newline.
- Produces `junit.mts`: `export function toJUnitXml(report: RunReport): string` — the spec's JUnit shape.
- Produces `write.mts`: `export function writeReportSync(report: RunReport, format: ReporterFormat, outputPath: string, version: string): void` — deep-applies `redact()` (from `src/redaction.mts`) to every string in the report, creates parent directories, writes with `fs.writeFileSync`. Throws on failure (the caller maps to exit 2).

- [ ] **Step 1:** Tests (fixture: 3 tests in 2 suites — passed, failed with 2 failure lines, skipped — plus a variant with `error: "Environment variable \"WITCHER_VAR_X\" is not set."` and no tests):
  - `toJsonReport` → parses to the spec shape; `summary` counts; `error` null/string; key order (`Object.keys`).
  - `toJUnitXml` → root attributes `tests="3" failures="1" errors="0" skipped="1"`, two `<testsuite>`s in order, `time="0.120"` for 120 ms, `<failure message="<first line>">` with both lines, `<skipped/>`; error variant → `errors="1"` and the `Witcher setup` testcase with `<error message=...>`.
  - `escapes and strips invalid XML characters`: name `a & <b> "c" 'd' \u0001 ✅` → attribute text `a &amp; &lt;b&gt; &quot;c&quot; &apos;d&apos;  ✅` (control char removed).
  - `redacts secrets in every string`: after `registerSecret("s3cret-value-123")`, a failure line, a test name and `error` containing it → written file (temp dir, both formats) does not contain it and contains `[redacted]`. `clearSecrets()` in `afterEach`.
  - `writeReportSync` creates missing parent directories; throws for a path whose parent is a file.
    Run, see failures.
- [ ] **Step 2:** Implement (no XML library; a small escape function). Tests pass. Commit.

---

## Wave 2 (sequential, on the merged result of wave 1)

### Task 5: Setup errors and exit code 2

The non-interactive runner's exit guard defaults `process.exitCode` to 2 (not 1) before the run starts. The flow controller exposes the in-progress report (`getPartialReport(): RunReport`) so the hang guard (Task 7) can write it. `version` comes from `package.json` (read once in `src/version.mts`, `export const WITCHER_VERSION: string`).

**Files:**

- Create: `src/errors.mts`
- Modify: `src/services/testFlowControllerService.mts`, `src/services/config/validators/testConfig.mts` (throw `WitcherSetupError`), `src/services/db/{postgres,mysql}.mts` connect (wrap), `src/cli-interfaces/non-interactive/runner.mts`, `src/cli-interfaces/interactive/runner.mts`, `src/index.mts`, tests in `src/services/testFlowControllerService.unit.test.mts`, `.github/workflows/verify.yml` (unknown command and missing key now expect 2).

**Interfaces:**

- Produces `src/errors.mts`: `export class WitcherSetupError extends Error` (`name = "WitcherSetupError"`, optional `cause`); `export const EXIT_PASSED = 0, EXIT_TESTS_FAILED = 1, EXIT_SETUP_ERROR = 2;`
- Changes `TestFlowControllerService.runTests(): Promise<{ outcome: "passed" | "failed" | "error"; report: RunReport }>` (uses Task 4's `RunReport`; `report.tests` may be empty until Task 6 — Task 5 fills `startedAt`, `durationMs`, `success`, `error`).

- [ ] **Step 1:** Failing tests: setup config load error → `outcome: "error"`, `report.error` = the message; invalid test units config (unknown key) → `"error"`; unset `WITCHER_VAR_*` → `"error"` (today these reject — change those 2 existing tests to expect the outcome); unsupported DBMS → `"error"`; a failing test → `"failed"`; all pass → `"passed"`; prompt exit still rethrows.
- [ ] **Step 2:** Implement. CLI: outcome → exit code; yargs `.fail` → exit 2; missing API key → exit 2; hang guard → exit 2. CLI check by hand: `node . bogus; echo $?` → 2; failing suite → 1; passing → 0; missing config file → 2.
- [ ] **Step 3:** Update `verify.yml` (unknown command → 2, missing key → 2; failing suite stays 1). Commit.

### Task 6: Record failures and outcomes per test unit (M5)

**Files:**

- Create: `src/output/testOutput.mts`, `src/output/testOutput.unit.test.mts`
- Modify: every place that prints a test unit failure (`grep -rn "❌" src --include='*.mts'`: `testRunnerService.mts`, `helpers.mts` table checks, `testFlowControllerService.mts` `runOneTest`), `src/services/testFlowControllerService.mts` (timing, suite names, `report.tests`).

**Interfaces:**

- Produces `src/output/testOutput.mts`:
  - `export function fail(message: string, stream: "error" | "info" = "error"): void` — prints with `console.error` or `console.info` (keep each call site's current stream: status-code and variable-setting failures use `info` today), text exactly as given; records `stripEmojiPrefix(message)` for the current test unit, if one is being recorded.
  - `export function startRecording(): void`, `export function stopRecording(): string[]`
  - `export function stripEmojiPrefix(message: string): string` — removes leading emoji, `❌`, whitespace and `-` (e.g. `"🛂 ❌ Assertion Failed for \"p\": x"` → `"Assertion Failed for \"p\": x"`).
- Consumes `evaluateAssertion` (Task 3) via `checkAssertion`; `TestOutcome` (Task 4).

- [ ] **Step 1:** Failing tests: `stripEmojiPrefix` cases; flow test: a failing assertion's line appears in `report.tests[i].failures`; a status code failure and a request error (ECONNREFUSED) are recorded; `suite` is the test units config name; two configs with a same-named test stay two entries; stop-on-failure → remaining tests `skipped` with `durationMs: 0` and their suite; `durationMs` ≥ the `/hang`-free request time and `> 0` for run tests.
- [ ] **Step 2:** Implement (replace failure-site `console.error`/`console.info` with `fail()`; printed text unchanged). Commit.

### Task 7: CLI options, report writing, CI and docs

**Files:**

- Modify: `src/cli-interfaces/non-interactive/runner.mts`, `src/index.mts` (apply `--no-color` before any output if possible, else at parse), `.github/workflows/verify.yml`, `readme.md`, `CHANGELOG.md`
- Test: `src/cli-interfaces/non-interactive/reportOptions.unit.test.mts` (pure helpers extracted from the runner)

**Interfaces:**

- Produces in `src/cli-interfaces/non-interactive/reportOptions.mts`: `export function resolveReportOptions(args: { reporter?: string; output?: string }): { format: ReporterFormat; outputPath: string } | undefined` (throws `WitcherSetupError` for a mismatch); `export function reportOnExit(partial: RunReport | undefined, options, version): void` used by the hang guard (writes with `error: "Witcher exited before the test run finished: a request never completed or failed."`).
- Consumes `writeReportSync` (Task 4), `WitcherSetupError`/exit codes (Task 5), `setColorEnabled` (Task 1).

- [ ] **Step 1:** Failing tests: `resolveReportOptions` cases (both, neither, only one → throws `/--reporter and --output/`); `reportOnExit` writes a report with that error (temp dir); writing to an unwritable path → setup error with the path in the message.
- [ ] **Step 2:** Wire `--reporter`, `--output`, `--no-color` (yargs `choices` for `--reporter`; `--no-color` via yargs boolean negation of `color`). Report written after every run that got past parsing; failure to write → exit 2.
- [ ] **Step 3:** CI E2E: the failing suite with `--reporter junit --output reports/witcher.xml` → file exists, contains `failures="1"` and `skipped="1"`; JSON variant checked with `node -e` (`summary.failed === 1`); a missing setup config with `--reporter json` → exit 2 and `error` set. Run `actionlint` (`docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:latest`).
- [ ] **Step 4:** README: reporters section with a GitHub Actions example (`mikepenz/action-junit-report`), exit code table, `--no-color`/`NO_COLOR`. CHANGELOG: exit code 2 (Breaking), reporters, `--no-color`, schemas (Added), M items (Changed). Commit.

---

## Implementation notes (as shipped)

- Task 2: the secrets root stays permissive (unknown keys accepted, as before); only `$schema` must be a string. `typebox` 1.4.7 is ESM-only, so `jest.common.mjs` loads `.mjs` files.
- Task 5: any error that escapes the run (other than Ctrl+C) is a setup error (`outcome: "error"`, exit 2), not only `WitcherSetupError`. The database connection is checked in `connect()`, so a configured but unreachable database exits 2 even when no test unit uses database checks.
- Task 6: a variable-setting failure prints the error message instead of the raw error object.
- Task 7: `getPartialReport()` also lists the test unit in flight (failed, "Did not finish: …") and the ones not started (skipped). `--version` prints Witcher's version (yargs read the user's `package.json` when installed). CI installs the packed package without dev dependencies (`scripts/check-packed-package.sh`).
- Code review follow-ups (2026-12-01): assertions compare strictly by type (B1; Postgres `bigint` parsed to a number when exact); TLS required by default for non-local database hosts (S6, `src/services/db/tls.mts`); interactive mode keeps its exit-0 behaviour (the spec's "same codes" for interactive mode was not implemented: an interactive session ends through "Exit" or Ctrl+C, not on a test result).
- After the review (2026-12-01): a failed test unit no longer ends the run. The `Option.StopOnFailure` boolean became `Option.OnFailure: "continue" | "stop" | "ask"`. Non-interactive runs continue by default (`--stop-on-failure` replaces the unreleased `--continue-on-failure`); interactive runs ask (skip / continue without asking / stop).
