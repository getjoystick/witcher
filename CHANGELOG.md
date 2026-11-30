# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.4.0] - 2026-11-30

Witcher 0.4.0 fixes assertions that passed without checking anything, makes runs fit for CI (timeouts, exit codes, JUnit and JSON reports) and keeps secrets out of configs and logs. Several changes can turn a green suite red; each such failure points at a check that was not doing what it claimed.

**Upgrading from 0.3.x:**

1. Use Node.js 22.13 or newer.
2. In CI, treat exit code `1` as "tests failed" and `2` as "Witcher could not run the tests".
3. Run your suites once and read new failures: assertions that used to pass vacuously, and config typos that used to be ignored, now fail with a message.
4. Databases on another host now need TLS: if yours has none, set `"ssl": false` in `databaseConnectionOptions`. MySQL 8 needs TLS even locally: set `ssl: true` or `sslCertificatePath`.
5. Endpoints slower than 30 seconds: set `testRunnerOptions.requestTimeoutMs` or `endpointDetails.timeoutMs`.
6. Optional: move API keys out of configs into `WITCHER_VAR_*` environment variables (`${ env.WITCHER_VAR_NAME }`) or the secrets file, and the Joystick key into `WITCHER_API_KEY`.

### Breaking

- Node.js 22.13 or newer is required (`engines.node: ">=22.13"`). Node 18 and 20 are end of life.
- **Exit code 2 when Witcher could not run the tests.** Exit code 1 now means only that a test unit failed. Exit code 2 covers CLI usage errors (an unknown command such as `witcher bogus`, which used to exit 0; a mistyped option such as `--secrte`, which used to be ignored; a missing argument), a missing Joystick API key, a setup, secrets or test units config that cannot be loaded or is invalid (including an unset `WITCHER_VAR_*` variable), an unsupported or unreachable database, and a run that exits before it finishes. CI scripts that check for exactly 1 need updating. The database connection is now checked before the first test unit, so an unreachable database fails the run up front instead of failing every database check.
- **Assertions that passed without checking anything now fail.** Suites that were green may turn red; each newly failing assertion was not testing what it claimed:
  - Values are compared with their own type. `value >=`, `<=`, `>`, `<` pass only when comparing numbers with numbers or strings with strings, and `value = 42` does not match the string `"42"` (the failure message shows both types). Missing values, `null`, booleans, objects, dates and numeric strings now fail ordering comparisons instead of passing.
  - Every `value` and `length` assertion fails when the path has no value. Previously `value != 1`, `value >= 5` and `length > 0` passed on a missing field.
  - `length` fails on values that have no length (objects, numbers, `null`).
  - `typeof object` no longer matches arrays or `null`; use `typeof array` / `typeof null`. `typeof null` now works (it could never pass before).
  - `tablesToCheck[].rowChecks` now run even when the table has no `expectedRowCountChange`. Previously they were skipped silently, with no output.
- Test unit configs with unknown keys now fail validation, naming the key (`/testUnits/0/validation must NOT have additional properties: "statuscode"`). Previously a typo in `endpointDetails`, `validation`, `tablesToCheck` or `variablesToSet` was silently ignored, so the check it was meant to configure never ran. The README examples used `expectedDelta`, which Witcher never read; use `expectedRowCountChange`.
- The secrets file rejects unknown keys, naming them (`Secrets config validation failed: must NOT have additional properties: "databaseConnectionOption"`). Previously any key was accepted, so a typo in `databaseConnectionOptions` silently turned database checks off. Allowed keys: `databaseConnectionOptions`, `initialTestRunVariables` and `$schema`.
- `validation.statusCode` must be a status code (100–599) or a non-empty list of codes and `"NNN-NNN"` ranges. Values that could never match, such as `["2x"]`, `["40x"]` or `["201 "]`, are now rejected. A single code in a list (`["201"]` or `[201]`) now works; it used to fail with `Expected: 201 | Got: 201`. Status classes such as `"2xx"` or `"5XX"` are accepted too, meaning `"200-299"` and `"500-599"`.
- Requests now time out after 30 seconds by default and fail the test unit ("Request timed out after 30000 ms."). Previously an endpoint that never answered hung the run indefinitely. Set `testRunnerOptions.requestTimeoutMs` for the run, or `endpointDetails.timeoutMs` for one test unit. `testRunnerOptions.debugResponseOptions` is no longer required when `testRunnerOptions` is set.
- **TLS is required by default for a database that is not on this machine** (anything but `localhost`, `127.x.x.x`, `::1` or a socket path), and the server certificate is verified against the system's trusted CAs. Previously connections used plain text unless a certificate was given, sending the database password across the network unencrypted. Set `"ssl": false` to connect without TLS; when a default-TLS connection fails, the error says so.
- PostgreSQL: `bigint` columns (and `count(*)`) are returned as numbers when exact, so `columnChecks` compare them with numbers (`value = 42`), as with MySQL's `BIGINT`. Values beyond 2^53 and `numeric`/`decimal` columns stay strings (`value = '12.50'`), as with MySQL's `DECIMAL`, because a number could lose precision.
- MySQL: the `mysql`/`promise-mysql` driver is replaced by `mysql2`. MySQL 8 and later now work (the old driver failed with `ER_NOT_SUPPORTED_AUTH_MODE`), but need TLS: set `ssl: true` or `sslCertificatePath`. See the README.
- MySQL: `tablesHaveNoUnexpectedRowCountChanges` now counts only the connected database. With broad grants it also counted `mysql`, `sys` and `performance_schema`, whose counts change on their own.

### Added

- JSON Schemas for the setup, test units and secrets configs, shipped in the package (`schemas/*.schema.json`). Add `"$schema": "./node_modules/witcher/schemas/test-units.schema.json"` (or the unpkg URL) to a config for autocompletion and validation in VS Code and JetBrains editors; configs now accept a root `$schema` key.
- Test reports for CI: `--reporter junit|json --output <file>`. Each test unit is listed with its suite (the test units config), status, duration and failure messages; a run that cannot start records the reason. Secrets are redacted in reports.
- `--no-color`. Colour is also off when `NO_COLOR` is set or output is not a terminal (previously the status code was always highlighted with ANSI codes).
- `${ env.WITCHER_VAR_NAME }` reads an environment variable, in test units and in `initialTestRunVariables`, so API keys for the services under test no longer have to be in the config. Only variables whose names start with `WITCHER_VAR_` can be read, so a config (which may be hosted on Joystick and edited by others) cannot read other secrets such as `GITHUB_TOKEN`. A missing or empty variable fails the run before any request is sent.
- The secrets file can hold `initialTestRunVariables`. They are merged into the setup config's key by key; previously, if present, they replaced the setup config's `initialTestRunVariables` entirely.
- Joystick runs can take the API key from the `WITCHER_API_KEY` environment variable or from an environment saved in interactive mode (`--profile <name>`), so it no longer has to be on the command line, where it is visible in shell history and process lists. `--apiKey` still works. An empty value counts as missing.
- `--continue-on-failure` for non-interactive runs: run every test unit even after one fails. Stopping at the first failure stays the default.

### Fixed

- A non-interactive run that never completes (for example, an HTTPS request through a proxy that drops the connection) now exits 2 with "Witcher exited before the test run finished", and still writes the `--reporter` report. Previously it could exit 0 without running any tests.
- `witcher --version` printed the version of the project Witcher was installed in (the nearest `package.json`), not Witcher's.
- A run stopped by an invalid config now says why in the console and in the `--reporter` report, for example the unknown key or the variable used before it is set.
- When the setup config cannot be loaded, Witcher now prints why (missing file, invalid JSON, a rejected Joystick API key or a network error). It used to print only "There was an error loading the test setup config".
- Typed variables without spaces, such as `${x:number}`, work like `${ x : number }`. Validation used to fail with "attempts to use variable before it is set".
- A variable captured from a `null` response value no longer crashes the test unit with a `TypeError`.
- `${ random.hash }` and `${ testRunHash }` are always 6 characters; they were occasionally shorter. The README described `random.hash` as 8 characters and `${ dateTime.now }` as `yyyy-mm-dd hh:mm:ss`; it is ISO 8601 UTC (`2026-11-30T07:54:41Z`).
- README examples now parse and validate; a unit test keeps them that way.
- A run that stops at the first failure now prints the test report, listing the failed test and the tests that did not run. Previously it ended with no summary.
- An error in one assertion or test unit no longer aborts the whole run. A missing response header fails an `exists` assertion instead of crashing, a `null` along a body path counts as no value, and an exception inside a test unit (for example a variable that a failed earlier test should have set) fails that test unit only.
- Response headers are looked up case-insensitively: `responseHeader.X-Custom` finds `x-custom`.
- MySQL 8: `countRowsForAllTables` read `table_name`, which MySQL 8 returns as `TABLE_NAME`, so `tablesHaveNoUnexpectedRowCountChanges` failed with `Table 'dbname.undefined' doesn't exist`.
- The CLI no longer waits about 10 seconds after a PostgreSQL run before exiting: database connections are closed when the run ends, including after a failure.
- PostgreSQL row counts (`expectedRowCountChange`, `tablesHaveNoUnexpectedRowCountChanges`) are compared as numbers; `count(*)` was returned as a string.
- Variable values containing `"`, `\` or a newline (for example a title captured from an API response) no longer crash the run with a `SyntaxError`, and a crafted value can no longer rewrite other fields of the request, such as redirecting its URL to another host. Variables are now substituted inside the parsed config instead of into its JSON text.
- `${ random.number : number }` now has the same value throughout a test unit, as documented. It used to change at every occurrence.
- Failure messages for `>=`, `<=`, `>`, `<` described the opposite expectation (for example `value >= 5` printed "Expecting response less than 5"). A failing `typeof array` now prints a message.
- Ctrl+C at any interactive prompt now exits cleanly with "Thank you! See you soon!" instead of printing a stack trace or, at "continue the test run?", being ignored.

### Security

- Debug output no longer prints secrets. With `showRequestErrors`, a failed request prints its error code, message, method and URL instead of the raw error, which included the request headers. The Joystick API key, values of `${ env.WITCHER_VAR_* }` variables, the secrets file's `initialTestRunVariables` (nested values too) and database user, password and certificate, and variables set with the new `"sensitive": true` (values of 8 characters or longer) are replaced with `[redacted]` in all output. Response headers that carry credentials (`authorization`, `cookie`, `set-cookie`, `*api-key*`, `*token*`, `*secret*`, `*password*`, `*session*`) are shown as `[redacted]`.
- The saved Joystick profile (`~/.witcher/.joystick.json`), which holds Joystick API keys, is now readable only by its owner: the directory is `0700` and the file `0600`. Existing profiles are tightened the next time Witcher reads them; they were created world-readable (`0755`/`0644`).
- New `databaseConnectionOptions.ssl` option. `ssl: true` requires TLS and verifies the server certificate against the system's trusted CAs (or the given `sslCertificate`/`sslCertificatePath`); `ssl: false` disables TLS (on PostgreSQL also when `PGSSLMODE` is set). Supported for PostgreSQL and MySQL.
- Table, schema and column names from test configs are now escaped (PostgreSQL and MySQL). A crafted table name could run arbitrary SQL with the credentials from the secrets file (reproduced: a table name ending in `"; DROP TABLE victim; --` dropped the table). Column names in `queryFilter` could rewrite the `WHERE` clause.
- Dependencies updated: axios 1.3.4 → 1.21.1, follow-redirects 1.15.2 → 1.16.3, form-data 4.0.0 → 4.0.6, crypto-js 4.1.1 → 4.2.0, @inquirer/prompts 2 → 8. `npm audit --omit=dev` reports 0 vulnerabilities (was 9, including 2 critical).

### Changed

- Config types and validation are generated from one set of schemas, written with TypeBox (`typebox` is a new dependency). Apart from the stricter checks listed under Breaking, configs are accepted and rejected as before.
- Internal: assertions are parsed by one module for validation and evaluation; run options no longer live in the interactive CLI module; no `any` types are left (ESLint reports no warnings); test unit failures go through one output function that also records them for reports.
- yargs 17 → 18. Help output now wraps at word boundaries.
- The published package contains only `dist/`, the JSON Schemas, the README, the CHANGELOG and the licence (44 files instead of 103).
- Development: tsx replaces ts-node, ESLint 10 with flat config, TypeScript 5.9. CI runs on Node 22, 24 and 26 against PostgreSQL 17 and MySQL 8.4 (with TLS), checks exit codes and reports end to end, and installs the packed package without dev dependencies. CI and publishing install dependencies with `--ignore-scripts`, so dependency install scripts cannot run with CI credentials.

## [0.3.1] - 2023-08-21

### Changed

- Minor removal of unnecessary code

## [0.3.0] - 2023-08-21

### Added

- Keywords, repository and homepage in `package.json`
- Demo configurations as an example of how to use `witcher`

### Changed

- README with TLDR section and summary about the project
- License updated to `MIT`

## [0.2.0] - 2023-08-18

### Added

- Param `waitForMs` to test unit configuration (will wait for given amount of time before running the test)
- Test web server for E2E verification of `witcher`
- E2E test for eventual-consistent APIs
- Verification pipeline step for E2E tests

### Changed

- Structure of testing configuration files
- README to reflect changes in the project

## [0.1.0] - 2023-08-14

### Added

- Interactive mode to visually select configuration for the test
- Non-interactive mode to run the application in CI environment
- Joystick as a data-source for testing configurations and devs collaboration
- Structure of configurations files
- Dedicated files structure to store secrets needed for tests (e.g. database credentials)
- Variables shared between test steps
- Assertions based on responses and changes in the database
