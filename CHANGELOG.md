# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

Table checks can now count only the rows that a test unit is about. Thus suites can run at the same time as other writers: other Witcher runs, people in the CMS, or background jobs. 0.4 configs work as before.

### Added

- **Scoped row counts: `tablesToCheck[].countFilter`.** Witcher counts only the rows that match the filter, before and after the request. For example, `{ "tableName": "ActionLogs", "countFilter": { "EnvironmentId": "${ envId : number }" }, "expectedRowCountChange": 1 }`. Without `countFilter`, Witcher counts the whole table, as before. `countFilter` needs `expectedRowCountChange`.
- **Filter operators.** In `countFilter`, `rowChecks[].queryFilter` and database variables, a value can be an operator object: `{ "!=": v }`, `{ ">": v }`, `{ ">=": v }`, `{ "<": v }`, `{ "<=": v }` or `{ "like": "pattern" }`. Several operators in one object must all be true. As in SQL, `!=` does not match rows where the column is `NULL`. `null` means `IS NULL`, and `{ "!=": null }` means `IS NOT NULL`. Witcher always sends values as query parameters. An unknown operator fails validation, for example `/testUnits/0/validation/tablesToCheck/0/countFilter/Name must NOT have additional properties: "ilike"`.
- **Variables from the database: `variablesToSet` with `"source": "db"`.** Witcher reads `column` from the one row in `tableName` that matches `queryFilter`. Use this, for example, to get the numeric ID behind a content ID. The value keeps its database type. The test unit fails if no row or more than one row matches, if the column does not exist, or if the value is `null`.
- A `variablesToSet` entry can use a variable that an earlier entry of the same test unit sets. Witcher now replaces the variables of each entry just before it sets the entry.
- You can put the same table in `tablesToCheck` more than one time, for example with different `countFilter` values. Each entry gets its own count.

### Changed

- `queryFilter` values must be a string, a number, a boolean, `null` or an operator object. Arrays and other objects now fail validation. On MySQL, they never worked. On PostgreSQL, Witcher compared them as JSON or array text.
- `null` in `queryFilter` now means `IS NULL`. Before, Witcher sent `= NULL`, which matches no rows. **This can turn a green check red:** a row check with a `null` filter and `rowCountAssertion: "value = 0"` passed without checking anything. Now it checks the rows where the column is `NULL`.
- With `tablesHaveNoUnexpectedRowCountChanges`, a table in `tablesToCheck` now gets its own row count before the request. Before, a table in `tablesToCheck` two times used the first count for both entries.

## [0.4.0] - 2026-12-01

Witcher 0.4.0 is a big one. It fixes assertions that passed without checking anything. It makes runs ready for CI, with timeouts, exit codes and JUnit or JSON reports. And it keeps secrets out of your configs and logs.

Some changes can turn a green suite red. That is on purpose: each new failure shows a check that did not do what it said.

**Upgrading from 0.3.x:**

1. Use Node.js 22.13 or newer.
2. In CI, read exit code `1` as "a test unit failed" and exit code `2` as "Witcher could not run the tests".
3. Run your suites once and read the new failures. Assertions that passed without checking anything, and typos in configs, now fail with a message.
4. If your database is on a different host and has no TLS, set `"ssl": false` in `databaseConnectionOptions`. If you use MySQL 8, set `ssl: true` or `sslCertificatePath`, also for a local database.
5. If your CI must stop at the first failure, add `--stop-on-failure`. By default, all test units now run.
6. If an endpoint takes more than 30 seconds, set `testRunnerOptions.requestTimeoutMs` or `endpointDetails.timeoutMs`.
7. Optional, but a good idea: move API keys out of your configs. Put them in `WITCHER_VAR_*` environment variables (`${ env.WITCHER_VAR_NAME }`) or in the secrets file. Put the Joystick API key in `WITCHER_API_KEY`.

### Breaking

- Witcher requires Node.js 22.13 or newer (`engines.node: ">=22.13"`). Node.js 18 and 20 are end of life.
- **Exit code 2 when Witcher cannot run the tests.** Exit code 1 now means only that a test unit failed. Exit code 2 is for these errors:
  - A CLI usage error: an unknown command (`witcher bogus` exited 0 before), an unknown option (Witcher ignored a mistyped `--secrte` before), or a missing argument.
  - No Joystick API key.
  - A setup config, secrets file or test units config that Witcher cannot load, or that is not valid. This includes an unset `WITCHER_VAR_*` variable.
  - A database that Witcher does not support or cannot connect to. Witcher now connects to the database before the first test unit, so this error stops the run at the start. Before, every database check failed.
  - A run that stops before it is complete.

  If a CI script checks for exit code 1 only, update it.

- **Assertions that passed without checking anything now fail.** A green suite can turn red. Each new failure is an assertion that did not test what it said:
  - Witcher compares values with their own type. `value >=`, `<=`, `>` and `<` pass only for a number against a number, or a string against a string. `value = 42` does not match the string `"42"`. The failure message shows the two types.
  - Ordering comparisons now fail for missing values, `null`, booleans, objects, dates and numeric strings. Before, they passed.
  - Each `value` and `length` assertion fails when the path has no value. Before, `value != 1`, `value >= 5` and `length > 0` passed on a missing field.
  - `length` fails on a value that has no length (an object, a number or `null`).
  - `typeof object` does not match arrays or `null`. Use `typeof array` or `typeof null`. `typeof null` now works. Before, it could never pass.
  - `tablesToCheck[].rowChecks` now run also when the table has no `expectedRowCountChange`. Before, Witcher skipped them and showed no output.
- **Non-interactive runs (CI) no longer stop at the first failure.** All test units run, and the report lists every failure. The exit code is 1 if one or more test units failed. To stop at the first failure, as before, add `--stop-on-failure`. Test units that use a variable from a failed test unit can also fail.
- **Unknown keys in a test units config now fail validation.** The message gives the key, for example `/testUnits/0/validation must NOT have additional properties: "statuscode"`. Before, Witcher ignored a typo in `endpointDetails`, `validation`, `tablesToCheck` or `variablesToSet`, so the check did not run. The README examples used `expectedDelta`, which Witcher never read. Use `expectedRowCountChange`.
- **Unknown keys in the secrets file now fail validation.** The message gives the key, for example `Secrets config validation failed: must NOT have additional properties: "databaseConnectionOption"`. Before, Witcher accepted all keys, so a typo in `databaseConnectionOptions` turned off database checks without a message. The permitted keys are `databaseConnectionOptions`, `initialTestRunVariables` and `$schema`.
- **`validation.statusCode` must be a valid status code.** Use a code (100–599), or a list of codes, `"NNN-NNN"` ranges and status classes:
  - A status class such as `"2xx"` or `"5XX"` means `"200-299"` or `"500-599"`.
  - A single code in a list (`["201"]` or `[201]`) now works. Before, it failed with `Expected: 201 | Got: 201`.
  - Witcher rejects values that can never match, such as `["2x"]`, `["40x"]` or `["201 "]`, and an empty list.
- **Requests time out after 30 seconds by default.** The test unit fails with "Request timed out after 30000 ms.". Before, an endpoint that did not answer stopped the run forever. To change the time, set `testRunnerOptions.requestTimeoutMs` for the run, or `endpointDetails.timeoutMs` for one test unit. `testRunnerOptions.debugResponseOptions` is not necessary now when you set `testRunnerOptions`.
- **TLS is required by default for a database on a different host.** "A different host" is all hosts except `localhost`, `127.x.x.x`, `::1` and a socket path. Witcher verifies the server certificate against the trusted CAs of the system. Before, the connection used plain text unless you gave a certificate, so the database password went across the network without encryption. To connect without TLS, set `"ssl": false`. If a default TLS connection fails, the error message tells you this.
- PostgreSQL: `bigint` columns and `count(*)` are now numbers when the value is exact. Thus `columnChecks` compare them with numbers (`value = 42`), as for the MySQL `BIGINT` type. Values larger than 2^53, and `numeric` and `decimal` columns, stay strings (`value = '12.50'`), as for the MySQL `DECIMAL` type. A number can lose precision.
- MySQL: the `mysql2` driver replaces `mysql` and `promise-mysql`. MySQL 8 and newer now work. The old driver failed with `ER_NOT_SUPPORTED_AUTH_MODE`. MySQL 8 needs TLS: set `ssl: true` or `sslCertificatePath`. The README gives more data.
- MySQL: `tablesHaveNoUnexpectedRowCountChanges` now counts only the connected database. With broad grants, it also counted `mysql`, `sys` and `performance_schema`. The row counts of these databases change without your test units.

### Added

- **JSON Schemas** for the setup config, test units config and secrets file, in the package (`schemas/*.schema.json`). Add `"$schema": "./node_modules/witcher/schemas/test-units.schema.json"` (or the unpkg URL) to a config. VS Code and JetBrains editors then give autocompletion and validation. Configs now accept a root `$schema` key.
- **Test reports for CI**: `--reporter junit|json --output <file>`. The report shows each test unit with its suite (the test units config), status, duration and failure messages. If a run cannot start, the report gives the reason. Witcher redacts secrets in reports.
- `--no-color`. Witcher also turns off colour when `NO_COLOR` is set or when the output is not a terminal. Before, Witcher always highlighted the status code with ANSI codes.
- `${ env.WITCHER_VAR_NAME }` reads an environment variable, in test units and in `initialTestRunVariables`. Thus API keys for the services that you test do not have to be in the config.
  - A config can read only variables with names that start with `WITCHER_VAR_`. A config can be on Joystick, where other people can edit it, so it must not read other secrets such as `GITHUB_TOKEN`.
  - If a variable is missing or empty, the run fails before Witcher sends a request.
- The secrets file can contain `initialTestRunVariables`. Witcher merges them into the `initialTestRunVariables` of the setup config, key by key. Before, they replaced all of the `initialTestRunVariables` of the setup config.
- For Joystick runs, Witcher can get the API key from the `WITCHER_API_KEY` environment variable, or from an environment that you saved in interactive mode (`--profile <name>`). Thus the key does not have to be on the command line, where shell history and process lists show it. `--apiKey` continues to work. Witcher ignores an empty value.
- **A failed test unit no longer ends the run.** All test units run, and the report lists every failure, so you can see all failures in one run. Under each failed test unit, the report shows why it failed.
- **Rerun only the failed test units** (interactive). After a run with failures, select "Yes, only the N failed test units". Witcher loads the configs again and runs only those test units, with the variables that the last run ended with (the same `testRunHash` too). The data that the last run changed is not reset.
  - Interactive mode asks what to do after each failure: skip it and continue (the default), continue without asking again, or stop the run. To run all test units without questions, turn off the option "Ask what to do when a test unit fails".
  - Non-interactive runs (CI) run all test units by default. To stop at the first failure, add `--stop-on-failure`.

### Fixed

- A slow or dropped connection to Joystick no longer makes the run wait forever without a message. Each Joystick request now has a 30-second timeout. Witcher retries network errors, timeouts and server errors two times, and tells you about each retry. Witcher gets each test units config with a separate request, at the same time, so one slow config does not delay or repeat the others. Witcher also tells you when it loads configs from Joystick.
- A non-interactive run that does not complete now exits 2 with "Witcher exited before the test run finished", and writes the `--reporter` report. An example is an HTTPS request through a proxy that drops the connection. Before, the run could exit 0 and run no tests.
- `witcher --version` showed the version of the project that Witcher was installed in (from the nearest `package.json`). It now shows the version of Witcher.
- When an invalid config stops a run, Witcher now tells you why, in the console and in the `--reporter` report. Examples are the unknown key, or the variable that a test unit used before it was set.
- When Witcher cannot load the setup config, it now tells you why: a missing file, invalid JSON, a Joystick API key that Joystick rejected, or a network error. Before, it showed only "There was an error loading the test setup config".
- Typed variables without spaces, such as `${x:number}`, now work as `${ x : number }` does. Before, validation failed with "attempts to use variable before it is set".
- A variable that has a `null` value from the response no longer stops the test unit with a `TypeError`.
- `${ random.hash }` and `${ testRunHash }` always have 6 characters. Before, they sometimes had fewer. The README said that `random.hash` has 8 characters and that `${ dateTime.now }` is `yyyy-mm-dd hh:mm:ss`. It is ISO 8601 UTC (`2026-11-30T07:54:41Z`).
- All README examples now parse and validate. A unit test makes sure that they continue to do so.
- A run that stops at the first failure now shows the test report, with the failed test unit and the test units that did not run. Before, the run stopped without a summary.
- An error in one assertion or test unit no longer stops the full run:
  - A missing response header fails an `exists` assertion. Before, the run stopped.
  - A `null` along a body path counts as no value.
  - An error in a test unit fails only that test unit. An example is a variable that a failed test unit had to set.
- Witcher finds response headers without regard to case: `responseHeader.X-Custom` finds `x-custom`.
- MySQL 8: `countRowsForAllTables` read `table_name`, but MySQL 8 returns `TABLE_NAME`. Thus `tablesHaveNoUnexpectedRowCountChanges` failed with `Table 'dbname.undefined' doesn't exist`.
- After a PostgreSQL run, the CLI no longer waits approximately 10 seconds before it exits. Witcher closes database connections when the run ends, also after a failure.
- Witcher compares PostgreSQL row counts (`expectedRowCountChange`, `tablesHaveNoUnexpectedRowCountChanges`) as numbers. Before, `count(*)` was a string.
- Variable values that contain `"`, `\` or a new line no longer stop the run with a `SyntaxError`. An example is a title from an API response. Also, a special value can no longer change other fields of the request, for example send it to a different host. Witcher now puts variables into the parsed config, not into its JSON text.
- `${ random.number : number }` now has the same value in all of a test unit, as the README says. Before, it had a new value at each occurrence.
- The failure messages for `>=`, `<=`, `>` and `<` gave the opposite expectation. For example, `value >= 5` showed "Expecting response less than 5". A failed `typeof array` now shows a message.
- Ctrl+C at an interactive prompt now exits correctly with "Thank you! See you soon!". Before, it showed a stack trace, or at "continue the test run?", it did nothing.

### Security

- **Debug output no longer shows secrets.**
  - With `showRequestErrors`, a failed request shows its error code, message, method and URL. Before, Witcher showed the raw error, which included the request headers.
  - Witcher shows `[redacted]` in all output in place of these values: the Joystick API key, `${ env.WITCHER_VAR_* }` values, the `initialTestRunVariables` of the secrets file (also nested values), the database user, password and certificate, and variables that you set with the new `"sensitive": true`. Witcher redacts values of 8 characters or more.
  - Witcher shows `[redacted]` for response headers that contain credentials: `authorization`, `cookie`, `set-cookie`, `*api-key*`, `*token*`, `*secret*`, `*password*` and `*session*`.
- The saved Joystick profile (`~/.witcher/.joystick.json`) contains Joystick API keys. Now only its owner can read it: the directory is `0700` and the file is `0600`. Before, all users could read it (`0755`/`0644`). Witcher corrects an existing profile the next time it reads the profile.
- New option `databaseConnectionOptions.ssl`, for PostgreSQL and MySQL:
  - `ssl: true` requires TLS. Witcher verifies the server certificate against the trusted CAs of the system, or against `sslCertificate`/`sslCertificatePath` if you give one.
  - `ssl: false` turns off TLS. On PostgreSQL, this is also true when `PGSSLMODE` is set.
- Witcher now escapes table, schema and column names from test configs (PostgreSQL and MySQL). Before, a special table name could run SQL commands with the credentials from the secrets file. We did this as a test: a table name that ended in `"; DROP TABLE victim; --` deleted the table. Column names in `queryFilter` could change the `WHERE` clause.
- Updated dependencies: axios 1.3.4 → 1.21.1, follow-redirects 1.15.2 → 1.16.3, form-data 4.0.0 → 4.0.6, crypto-js 4.1.1 → 4.2.0, @inquirer/prompts 2 → 8. `npm audit --omit=dev` finds 0 vulnerabilities. Before, it found 9, and 2 of them were critical.

### Changed

- Witcher makes the config types and validation from one set of schemas, which use TypeBox (`typebox` is a new dependency). The only changes to what configs Witcher accepts are the stricter checks in Breaking.
- Internal changes:
  - One module parses assertions, for validation and for evaluation.
  - The run options are no longer in the interactive CLI module.
  - The code has no `any` types. ESLint shows no warnings.
  - All test unit failures go through one output function, which also records them for reports.
- yargs 17 → 18. The help output now wraps at word boundaries.
- The package contains only `dist/`, the JSON Schemas, the README, the CHANGELOG and the licence: 44 files, not 103.
- Development:
  - tsx replaces ts-node. ESLint 10 with a flat config. TypeScript 5.9.
  - CI runs on Node.js 22, 24 and 26, with PostgreSQL 17 and MySQL 8.4 (with TLS). CI does end-to-end checks of exit codes and reports, and installs the packed package without dev dependencies.
  - CI and publishing install dependencies with `--ignore-scripts`. Thus install scripts of dependencies cannot run with CI credentials.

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
