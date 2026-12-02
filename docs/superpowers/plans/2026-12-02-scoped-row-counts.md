# Plan: scoped row counts and DB variable capture

Spec: `docs/superpowers/specs/2026-12-02-scoped-row-counts.md`. Each task is test first: write the failing test, run it and see it fail, write the code, run it and see it pass.

Gate after each task: `npx tsc --noEmit` and `npm run test:unit`. Integration tests need PostgreSQL 17 and MySQL 8.4 (see `.github/workflows/verify.yml`; locally, containers on free ports with `WITCHER_IT_PG_PORT`, `WITCHER_IT_MYSQL_PORT` and `WITCHER_IT_MYSQL_TLS_CA`).

## Task 1: the filter grammar and the WHERE builder

- Test (`src/services/db/filter.unit.test.mts`): scalars become `=`. `null` becomes `IS NULL`, and `{"!=": null}` becomes `IS NOT NULL`. Each operator maps to its SQL. Several operators are joined with `AND`. The placeholders are numbered (`$1`, `$2`) for PostgreSQL and `?` for MySQL. An unknown operator, `__proto__`, `constructor`, an empty operator object, an array or an object value are rejected with the run-time message. The identifier quoting function is called for every column.
- Code: `src/services/db/filter.mts` with `buildWhere(filter, quoteIdentifier, placeholder)` and the `FILTER_OPERATORS` map.

## Task 2: schemas

- Test (`schemaCharacterization.unit.test.mts`): `countFilter` is accepted with `expectedRowCountChange`. It is rejected alone, when empty, with an unknown operator (the error names the key), with an array value, or with a `like` that is not a string. `queryFilter` accepts operators, and rejects arrays and objects. A DB capture is accepted. It is rejected without `tableName`, `queryFilter` or `column`, with `path`, or as a response entry with DB keys. A response entry with `source: "response"` is accepted.
- Code: `FilterSchema` and `ConditionSchema` (one schema, so Ajv errors name the key), `TableToCheckSchema.countFilter` with `dependencies`, and `PathToVariableMapSchema` with `if`/`then`/`else`. Run `npm run schemas`.

## Task 3: database services

- Integration test (PostgreSQL and MySQL): `countRows` with a filter. `getRowsByFilter` with each operator, `IS NULL`, and `LIKE`. A string and a number select the same rows on a `bigint` column. MySQL: a number against a text column. An injection attempt in a column name and in a value is harmless.
- Code: `countRows(tableName, schemaName?, filter?)`. Both `countRows` and `getRowsByFilter` use `buildWhere`.

## Task 4: before counts and checks

- Test (`helpers.tables.unit.test.mts`, FakeDb with filters): a scoped count ignores rows outside the filter. The same table listed twice gets two before counts. With `tablesHaveNoUnexpectedRowCountChanges`, a listed scoped table uses its scoped count, and unlisted tables still use whole-table counts. The messages include the filter. A count query error fails with the table and filter.
- Code: `countRowsBefore(validation, db)` returns `{ listed: (number | undefined)[], others }`. `checkTables` takes it. `TestRunnerService.runTest` uses both.

## Task 5: DB capture and late variable substitution

- Test (a new `testRunnerService.dbCapture.unit.test.mts`, against a local HTTP server and a fake database, and `testConfig.unit.test.mts`): exactly one row sets the variable with the driver type. No row, several rows, a missing column, a null value and no database each fail with the message from the spec. `sensitive` redacts. An entry can use a variable that an earlier entry set. `random.hash` is the same in the entries as in the request. The validator accepts a later entry that uses an earlier entry's variable, and rejects the reverse order.
- Code: `replaceVariables(node, variables, predefined?)` (generic). `setTestRunVariables` handles both sources. `validateConfigsAndExtractTestSet` checks the `variablesToSet` entries in order.

## Task 6: E2E config, docs

- `tests/configs/testWebServerPostgresUnits.json`: add a DB capture, a `countFilter` with `like` and the captured id, and a `rowChecks` filter with an operator. CI seeds `witcher_e2e_widgets`, so the existing E2E step runs them.
- README (ASD-STE100): `countFilter`, the filter grammar, DB capture, "only identity filters isolate", and the limits of `tablesHaveNoUnexpectedRowCountChanges`. `readme.unit.test.mts` validates the new `jsonc` examples.
- CHANGELOG `## [Unreleased]`: Added, Changed.

## Task 7: full gate

`npm run lint`, `npx tsc --noEmit`, `npm run test:unit`, `npm run test:integration`, `npm run build`, and the PostgreSQL E2E config against a local web server, with `HOME` set to a temporary directory. Check each exit status directly.
