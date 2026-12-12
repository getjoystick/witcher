# Scoped row counts, filter operators and DB variable capture

## Problem

`tablesToCheck[].expectedRowCountChange` counts the whole table before and after the request. `tablesHaveNoUnexpectedRowCountChanges` does the same for every other table. Thus any other write to a counted table during the request fails the test: another Witcher run, a person in the CMS, or a background job. The Joystick dev1 post-deploy suites have 234 such checks on 16 tables (61 on `ActionLogs`, which every user action writes to). They could only run one at a time, on a quiet server.

## What this adds

- **`tablesToCheck[].countFilter`**: the before and after counts see only the rows that match. It needs `expectedRowCountChange`. Without it, the count is the whole table, as in 0.4.
- **One filter grammar** for `countFilter`, `rowChecks[].queryFilter` and DB captures:
  - A scalar means `=`, and `null` means `IS NULL`.
  - Operator objects use `!=`, `>`, `>=`, `<`, `<=` and `like`. All conditions are joined with `AND`.
  - Identifiers are escaped and values are bound parameters. Operators come from a fixed map, and an unknown operator fails validation.
- **DB variable capture**: a `variablesToSet` entry with `"source": "db"` reads `column` from the one row that matches `queryFilter`. The value keeps the driver type (a bigint is a number).
- **In-order `variablesToSet`**: an entry can use a variable that an earlier entry of the same test unit set. For example, a response `contentId` can then be used to read the numeric DB id.
- **Before-counts per entry**: the same table can be listed twice with different filters.

### Example: an `ActionLogs` check

Before (whole table; any other writer breaks it):

```json
{ "tableName": "ActionLogs", "expectedRowCountChange": 1 }
```

After (only this test's environment):

```json
{
  "variablesToSet": [
    { "variableName": "envContentId", "path": "responseBody.contentId" },
    {
      "variableName": "envDbId",
      "source": "db",
      "tableName": "Environments",
      "queryFilter": { "ContentId": "${ envContentId }" },
      "column": "Id"
    }
  ]
}
```

```json
{
  "tableName": "ActionLogs",
  "countFilter": { "EnvironmentId": "${ envDbId : number }" },
  "expectedRowCountChange": 1
}
```

## Evidence

**Local gate:** `npm run lint`, `npx tsc --noEmit`, `npm run test:unit`, `npm run test:integration` and `npm run build` all exit 0.

- The integration tests ran on PostgreSQL 17, PostgreSQL 17 with TLS, and MySQL 8.4 with TLS. They cover each operator, string versus number on bigint columns, `IS NULL` and `!=` with `NULL`, `LIKE` case sensitivity, and injection attempts in column names and values.
- The E2E PostgreSQL config now has a DB capture and scoped counts.

**dev1:** all 233 count checks of the dev1 post-deploy suites were converted to scoped counts (229) or row checks (4), and `tablesHaveNoUnexpectedRowCountChanges` was removed. The suites ran with this build:

- Full set: 404/406. The 2 failures are known backend failures, not Witcher.
- Two full runs at the same time: every DB count passed in both runs. The only extra failures were 3 API list-length checks in feature-groups. Those are suite issues, since fixed.
- Three parallel runs of configs and feature-groups: 85/85 each.

## Backward compatibility

0.4 configs run as before, with these changes (listed in the CHANGELOG under "Changed"):

- `queryFilter` values must be a string, number, boolean, `null` or an operator object. Arrays and other objects never worked on MySQL, and on PostgreSQL they were compared as JSON or array text.
- `null` in `queryFilter` now means `IS NULL`. Before, it was `= NULL`, which matches no rows. A row check with a `null` filter and `rowCountAssertion: "value = 0"` passed without checking anything, and can now fail.
- With `tablesHaveNoUnexpectedRowCountChanges`, a listed table now gets its own before-count.

## Decisions to confirm

Spec: `docs/superpowers/specs/2026-12-02-scoped-row-counts.md`.

1. The new key is `countFilter`, not a table-level `queryFilter`.
2. `rowChecks[].queryFilter` gets the operators too. Arrays and objects as values fail validation, and `null` means `IS NULL`.
3. A DB capture needs exactly one row and a non-null value, and `queryFilter` is required.
4. `variablesToSet` entries are replaced late and in order.
5. `tablesHaveNoUnexpectedRowCountChanges` may be used with scoped checks. Unlisted tables stay whole-table counts, so the flag is still not safe with concurrent writers.
6. `LIKE` case sensitivity follows the database.
7. This is a minor release with a "Changed" section, not "Breaking".
8. `!=` does not match `NULL` rows, as in SQL.
9. A test unit cannot scope a count by the id of a row it creates itself, because filters are replaced before the request. Use a value that is known before the request, such as a name with `${ testRunHash }`.

Decisions 1–8 are accepted as defaults. 9 is a documented limit; the dev1 migration worked within it.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
