# Spec: scoped row counts and DB variable capture

Target: the next Witcher release after 0.4.0, on `feature/scoped-row-counts`.

## Problem

`tablesToCheck[].expectedRowCountChange` counts the whole table before the request and again after it, then asserts the difference. `tablesHaveNoUnexpectedRowCountChanges` does the same for every other table. Any other write to a counted table during the request fails the test: another Witcher run, a person in the CMS, a background job. The Joystick dev1 post-deploy suites have 234 such checks on 16 tables (61 on `ActionLogs`, which every user action writes to), so they can only run one at a time, on a quiet server.

## Goals

1. A count check can count only the rows that the test unit is about.
2. Filters can select rows by equality and by a small set of comparisons, with values always sent as bound parameters.
3. A test unit can read a value from a database row into a variable, for example the numeric id behind a content ID, so a later test unit can filter by it.
4. 0.4 configs behave as before.

## Non-goals

- Raw SQL in configs.
- Making `tablesHaveNoUnexpectedRowCountChanges` safe with concurrent writers (it cannot be: see below).
- Aggregates (`max(id)`), joins, `OR`, `IN`, `BETWEEN`, `ILIKE`.

## Key insight: only identity filters isolate

A count is safe from concurrent writers only if no other writer can create rows that match the filter. A filter on something that only this test owns does that: the id of an environment the run created, or a name that contains `${ testRunHash }`. A time window (`CreatedAt >= start`) or "id greater than the id before" does not. Another writer's rows match too. The comparison operators are still useful to narrow a count, but the README tells users to scope by identity.

## Config syntax

### `countFilter` on a table check

```jsonc
{
  "tableName": "ActionLogs",
  "countFilter": { "EnvironmentId": "${ envId }", "Action": "publish" },
  "expectedRowCountChange": 1
}
```

- Optional. If set, the before and after counts are `SELECT count(*) FROM t WHERE <filter>`.
- Requires `expectedRowCountChange` (schema `dependencies`). A filter on a table check that counts nothing is a mistake.
- Must have at least one column.
- Without `countFilter`, the count is the whole table, as in 0.4.

### Filter grammar (shared)

`countFilter`, `rowChecks[].queryFilter` and the DB capture's `queryFilter` use one grammar. Each key is a column name. Each value is a condition. All conditions must be true (`AND`).

| Condition                           | SQL                                                                                     |
| ----------------------------------- | --------------------------------------------------------------------------------------- |
| `"abc"`, `42`, `true`               | `"col" = $n`                                                                            |
| `null`                              | `"col" IS NULL`                                                                         |
| `{ "!=": v }`                       | `"col" <> $n` (`v` is a string, number or boolean; as in SQL, `NULL` rows do not match) |
| `{ "!=": null }`                    | `"col" IS NOT NULL`                                                                     |
| `{ ">": v }`, `">="`, `"<"`, `"<="` | `"col" > $n` (`v` is a string or number)                                                |
| `{ "like": "AutoTest-%abc%" }`      | `"col" LIKE $n` (`v` is a string)                                                       |

- An operator object has one or more operators, which are joined with `AND`: `{ ">=": 10, "<": 20 }`.
- Column names are escaped as identifiers (`pg.escapeIdentifier`, `mysql.escapeId`). Values are always bound parameters. The SQL operator comes from a fixed map (own-property lookup), never from config text.
- Arrays and other objects are not values. On MySQL they never worked (`'[object Object]'`, or `= 1, 2`, a syntax error).
- `LIKE` follows the database: case-sensitive on PostgreSQL, usually case-insensitive on MySQL (collation). `%` and `_` are wildcards, and `\` escapes them.

### DB variable capture (`variablesToSet` with `source: "db"`)

```jsonc
{
  "variableName": "envId",
  "source": "db",
  "tableName": "Environments",
  "schemaName": "public", // optional
  "queryFilter": { "ContentId": "${ contentId }" },
  "column": "Id",
  "sensitive": false // optional
}
```

- `source` is `"response"` (the default) or `"db"`. A `db` entry needs `tableName`, `queryFilter` and `column`, and must not have `path`. A response entry needs `path` and must not have the DB keys (JSON Schema `if`/`then`/`else`).
- The filter must match exactly one row. The value keeps the driver type: a `bigint` is a number when exact (0.4 rule), so `"${ envId : number }"` works.
- It runs where response captures run: after the request, and only if the status code check passed.

## Semantics

### Order and timing of variables

- The test unit, without `variablesToSet`, has its variables replaced when it starts, as before. So `countFilter` can use only variables that were set before the test unit starts.
- Each `variablesToSet` entry has its variables replaced just before it runs, in list order, with the same `random.*` and `dateTime.now` values as the rest of the test unit. Thus an entry can use a variable that an earlier entry of the same test unit set. Example: a POST returns `contentId`, and the next entry reads `Environments.Id` where `ContentId = ${ contentId }`. The config validator follows the same rule.
- For a test unit that creates the row it counts, use a value that is known before the request: `{ "Name": { "like": "%${ testRunHash }%" } }`, or a value from the request body.

### Before counts

- Each `tablesToCheck` entry with `expectedRowCountChange` gets its own before count, with its own filter, by list index. The same table can be listed twice with different filters (`ActionLogs` for environment A: +1, for environment B: 0). In 0.4 the before count was found by table name, so the second entry got the first entry's count.
- With `tablesHaveNoUnexpectedRowCountChanges`, the listed entries are counted the same way (scoped if filtered). Before, they took the whole-table count from the all-tables pass.

### `tablesHaveNoUnexpectedRowCountChanges`

Unchanged for tables that are not listed: whole-table counts, delta 0. A listed table (by name, as in 0.4) uses only its own check, scoped or not. Thus the mix is allowed. The flag is still not safe with concurrent writers. The README says so, and recommends that suites that run in parallel do not use it.

### Types

- Filter values are bound parameters. Witcher sends the JSON type unchanged and does not convert it. The database converts the value to the column type, as SQL does.
- On a `bigint` or `integer` column, `"42"` and `42` select the same rows on both databases. Thus `"${ envId }"` (text) and `"${ envId : number }"` both work. PostgreSQL rejects a non-numeric string for an integer column with an error, which fails the check.
- On MySQL, a number against a text column converts the column values to numbers (`'abc' = 0` is true). Use strings for text columns.
- Witcher's strict types (no coercion between numeric strings and numbers) apply to assertions on values read from the database. That rule is unchanged.

## Messages

| Case                        | Message                                                                                                                                      |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Scoped count, pass          | `Table 'ActionLogs' with filter '{"EnvironmentId":42}': Before: 3 After: 4`, then `... row count changed by 1 as expected.`                  |
| Scoped count, fail          | `Table 'ActionLogs' with filter '{"EnvironmentId":42}': row count did not change by 1 as expected. Actual change: 2`                         |
| Count query error           | `Table 'ActionLogs' with filter '{...}': could not count the rows before the request: column "Foo" does not exist` (and "after the request") |
| Unknown operator (config)   | `/testUnits/0/validation/tablesToCheck/0/countFilter/Name must NOT have additional properties: "ilike"`                                      |
| Unknown operator (run time) | `Unknown filter operator "ilike" for column "Name". Use one of: !=, >, >=, <, <=, like.`                                                     |
| `countFilter` alone         | `/testUnits/0/validation/tablesToCheck/0 must have property expectedRowCountChange when property countFilter is present`                     |
| Capture: no row             | `Variable 'envId': no row in table 'Environments' matches filter '{"ContentId":"abc"}'.`                                                     |
| Capture: several rows       | `Variable 'envId': more than one row in table 'Environments' matches filter '{...}'. The filter must match exactly one row.`                 |
| Capture: no such column     | `Variable 'envId': table 'Environments' has no column 'Id'.`                                                                                 |
| Capture: null               | `Variable 'envId': column 'Id' is null in table 'Environments'.`                                                                             |
| Capture: no database        | `Variable 'envId': reading a variable from the database needs databaseConnectionOptions in the setup config.`                                |

Unfiltered counts print exactly as in 0.4.

## Backward compatibility

- A count without `countFilter` is a whole-table count, as in 0.4. Output is unchanged.
- `variablesToSet` entries without `source` are response entries, as in 0.4.
- Changed (in the CHANGELOG):
  - `queryFilter` values must be a string, number, boolean, `null` or an operator object. Arrays and other objects now fail validation. On MySQL they never worked. On PostgreSQL they were compared as JSON or array text.
  - `null` in `queryFilter` now means `IS NULL`. Before, it was `= NULL`, which matches no rows. A row check that expected rows failed. A row check with `rowCountAssertion: "value = 0"` passed without checking anything, and can now fail (green to red, on purpose).
  - A listed table now gets its own before count also with `tablesHaveNoUnexpectedRowCountChanges`, and a table listed twice gets two counts. Results change only where the 0.4 result was wrong.

## Alternatives rejected

- **Table-level `queryFilter`.** Same name as `rowChecks[].queryFilter` but a different job: does it also filter the row checks? A separate name, `countFilter`, makes clear that it scopes only the count. Both keys use one grammar.
- **A raw SQL `WHERE` string.** Variables come from API responses, so this invites SQL injection. It also differs between databases.
- **Before/after row-id snapshots (diff the rows).** Needs a primary key, reads whole tables, and still sees other writers' rows.
- **Transactions or locks.** Witcher cannot control the server's transactions.
- **Refusing `tablesHaveNoUnexpectedRowCountChanges` with scoped checks.** It breaks nothing to allow the mix, and refusing would break configs that work today.
- **Applying filters to all tables in `tablesHaveNoUnexpectedRowCountChanges`.** Unlisted tables have no filter.
- **Capturing through `rowChecks`.** Row checks may match many rows and are assertions. Capture is a different job, and `variablesToSet` is where users look for it.
- **A bigger operator set (`in`, `between`, `ilike`, `not like`).** It can be added later without a breaking change. Every operator added is more to test on two databases.

## Decisions to confirm

1. The new key is `countFilter`, not a table-level `queryFilter`.
2. `rowChecks[].queryFilter` gets the operator grammar too. Arrays and objects as values now fail validation, and `null` means `IS NULL`.
3. A DB capture needs exactly one row and a non-null value. `queryFilter` is required (no whole-table capture).
4. `variablesToSet` entries are replaced late and in order, so an entry can use a variable set by an earlier entry of the same test unit.
5. `tablesHaveNoUnexpectedRowCountChanges` with scoped checks is allowed. Unlisted tables stay whole-table, and listed tables are still matched by table name only (not schema), as in 0.4.
6. `LIKE` case sensitivity follows the database. Witcher does not normalise it.
7. The release is a minor version (0.5.0) with a "Changed" section, not "Breaking". The changed behaviours affect checks that never worked, plus one green-to-red case: a `null` filter with `rowCountAssertion: "value = 0"`, which passed without checking anything.
8. `!=` follows SQL: `{ "!=": "abc" }` does not match rows where the column is `NULL`. Witcher does not add `OR col IS NULL`.
9. **A test unit cannot scope a count by the id of a row that it creates itself.** `countFilter` and `rowChecks[].queryFilter` are replaced before the request, and the validator rejects a variable that the same test unit sets. So "create an environment and expect +1 `ActionLogs` row for it" needs a column with a value that is known before the request (a name with `${ testRunHash }`, a value from the request body), or a whole-table count. This can limit how many of the 234 dev1 checks can be scoped. Possible follow-up, not built: replace `rowChecks` variables after `variablesToSet`, because row checks run only after the request. A count cannot do that, because its before count needs the filter before the request.
