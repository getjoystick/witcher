# Witcher API Tester

![witcher-icon-250](https://github.com/getjoystick/witcher/assets/1041852/38a968f9-7e26-4cb7-8da0-e2027bb3018f)

Witcher is a lightweight and easy to maintain API tester that is configuration driven. Run with just two simple JSON configs; no need to learn a complicated system.

- Make API calls, then validate any part of the response header or body.
- Set variables using any part of the response body or header, then use the variables in subsequent tests/calls.
- Check for side-effects in a database (PostgreSQL or mySQL supported) after each API call.
- Contributions welcome!

<table>
  <tr>
    <td>✅</td>
    <td>Run Locally, Interactive Mode</td>
    <td>All configs stored locally. API calls are made from your local machine to the specified endpoints and database connections.</td>
  </tr>
  <tr>
    <td>✅</td>
    <td>Use Configs Hosted on Joystick</td>
    <td>Configs are retrieved from the <a href="https://www.getjoystick.com">Joystick</a> remote config service, where your entire team then can keep them up-to-date, and always run with the latest configs.</td>
  </tr>
  <tr>
    <td>✅</td>
    <td>Run in Non-Interactive Mode</td>
    <td>Perfect for running on a remote machine. Run using one command line. Use configs from the working directory, or grab them from Joystick by passing in API key and config ContentId.</td>
  </tr>
  <tr>
    <td>✅</td>
    <td>Run as Github Action</td>
    <td>The <a href="https://github.com/marketplace/actions/run-api-test-with-witcher">Witcher Github Action</a> is great for integrating with any Github Action CI/CD pipeline for pre/post deployment API validation. Can also use configs that you push on during the deployment process, or retrieve them from Joystick.</td>
  </tr>
</table>

# Prerequisites

- Node.js 22.13 or higher
- `npm`

# Installation

Witcher can be run using the `npx` command. This will download the latest version of Witcher and run it. Make sure you have npx installed globally (`npm i -g npx`).

```bash
npx witcher
```

Otherwise, you can install `witcher` globally with `npm i -g witcher` which will allow you to run `witcher` without `npx`

> **Note**
> If you use global installation – make sure your "PATH" environment variable contains the
> folder where `npm` puts the binaries

# TLDR; Jump Right In!

1. Download the two files in the `witcher-demo` folder of this repo.

2. Run `npx witcher` in the same directory as the two files. Press enter again to proceed with default options.

   ![Step 1](https://github.com/getjoystick/witcher/assets/1041852/5bca0f23-4108-49b0-9a52-711804b64426)

3. Select option 2 to run locally.

   ![Step 2](https://github.com/getjoystick/witcher/assets/1041852/318339e3-e061-4e36-a87a-7d1db5ecc73b)

4. For the set setup config, select `demo-setup.json`.

   ![Step 3](https://github.com/getjoystick/witcher/assets/1041852/38c9974a-7f0a-482b-a99d-9e2f0f0bf2a6)

5. Continue without secrets, since we don't need to check a DB.

   ![Step 4](https://github.com/getjoystick/witcher/assets/1041852/6fa4e380-6a0e-483a-9083-9aea577fd1c4)

6. The test will run and you will get a report!

   ![Step 5](https://github.com/getjoystick/witcher/assets/1041852/c46a58fc-5366-4760-b550-5947753eed6a)

# Setup the Configuration Files

## Running Using Local Configs

`./test-json/testSetup.json` and `./test-json/testUnits.json` are the templates to start from. They have comments inside to help guide you. Update them to fit your API.

## Running with Joystick Hosted Configs

[Joystick](https://www.getjoystick.com/) is a robust and modern remote configuration service. Using Witcher with Joystick-hosted configs means your entire team can collaborate and update the test configs. Everyone can see exactly what is being run, and update them instantly.

### Setup / First Time

- [Create an account](https://app.getjoystick.com/) on Joystick.
- In Joystick, find or create an appropriate environment for your test configs.
- [Add](https://docs.getjoystick.com/content-management-configs/) the test configs to Joystick:
  - Click on "Create config" on the page of environment
  - Paste the contents of `./test-json/testUnits.json` into editor
  - Change the config to fit your API
  - Specify the name of the config in the "Content ID" field (e.g. "testsuite-dev-billing")
  - Click on "Save"
- Add the root setup config:
  - Click on "Create config"
  - Paste the contents of `./test-json/testSetup.json` into editor
  - Change the root config to fit your API
  - In the `testUnitsConfigs` specify the `Content ID` of the test suite created in the previous step
  - Specify the name of the setup config in the "Content ID" field (e.g. "testsetup-dev")
  - Click on "Save"

# Running in interactive mode

## Running Using Local Configs

- Run `npx witcher`
- Options to Toggle:
  - `Interactive` – run tests one by one
  - `Stop on Failure` - stop the test suite on the first failure.
- Choose `File on your computer` as data source
- Select one of the files placed in the current working directory
- Optionally select database connection secrets from `./secrets` folder

## Running with Joystick Hosted Configs

- `npx witcher`
- Choose options:
  - `Interactive` – run tests one by one
  - `Stop on failure` - stop the test suite on the first failure
- Choose `Joystick` as a data source
- For the first time, you'll be requested to name the environment and specify the API key. You can find the API key in the settings of the environment on Joystick.
- Paste the `ContentID` of the root config created in the first-time setup step
- Optionally select secrets from `./secrets` folder
- The environment info is stored locally (`homeDirectory + "/.witcher/.joystick.json"`) so when you run `witcher` again, you can select an existing profile. The file contains your API keys, so Witcher keeps it readable only by you (the directory is `0700`, the file `0600`).

# Running in CI environment (non-interactive mode)

## In Github Actions

Please refer to the [documentation](https://github.com/marketplace/actions/run-api-test-with-witcher) of running Witcher in Github Actions

## In other CI environments

Witcher supports running in non-interactive mode and passing all necessary parameters as CLI arguments.
Please refer to the `--help` output for the list of available options.

```bash
npx witcher --help
```

Typical usage for local config may look like this:

```bash
npx witcher local ./testWebServerSetup.json --secret ./path/to/secret.json

# Run every test unit even after one fails (by default the run stops at the first failure):
npx witcher local ./testWebServerSetup.json --continue-on-failure
```

And for Joystick-hosted config, with the API key in the `WITCHER_API_KEY` environment variable (for example from a CI secret):

```bash
WITCHER_API_KEY="$JOYSTICK_API_KEY" npx witcher joystick --configId 'test-webserver-setup' --secret ./path/to/secret.json

# Or use an environment saved in interactive mode (~/.witcher/.joystick.json), by name:
npx witcher joystick --profile dev1 --configId 'test-webserver-setup'
```

Witcher takes the key from `--apiKey` or `--profile` (passing both is an error), otherwise from `WITCHER_API_KEY`. Avoid `--apiKey 'xxxxxxxxxxx'` where you can: a key on the command line ends up in shell history and is visible to other users in process lists.

### Exit codes

| Code | Meaning                                                                                                                                                                                                                                                                                                                               |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | Every test unit that ran passed.                                                                                                                                                                                                                                                                                                      |
| `1`  | At least one test unit failed.                                                                                                                                                                                                                                                                                                        |
| `2`  | Witcher could not run the tests: a usage error (unknown command or option, missing argument), no Joystick API key, a config that cannot be loaded or is invalid (including an unset `WITCHER_VAR_*` variable), an unsupported or unreachable database, a report file that cannot be written, or a run that exited before it finished. |

### Test reports for CI

Add `--reporter junit` or `--reporter json` with `--output <file>` to also write a report. Each test unit is listed with its test units config (as the suite), status (`passed`, `failed` or `skipped`), duration and failure messages. The report is also written when Witcher cannot run the tests, with the reason. Secrets are redacted in reports as in the console output.

```bash
npx witcher local ./testSetup.json --reporter junit --output reports/witcher.xml
```

JUnit reports show up in most CI test views. For example, in GitHub Actions:

```yaml
- run: npx witcher local ./testSetup.json --reporter junit --output reports/witcher.xml
- uses: mikepenz/action-junit-report@v5
  if: always()
  with:
    report_paths: reports/witcher.xml
```

### Colour

Output is coloured only when it goes to a terminal. `--no-color`, or the `NO_COLOR` environment variable, turns colour off.

# Notes and Details

- Supporting PostgreSQL and mySQL database out-of-the-box. Can be easily extended.
- Witcher requires two configurations: a Test Setup "root" config and one or more Test Units config. The Test Setup config can reference or more Test Units config.
- For an example with comments if you have have a PostgreSQL db to check see: `./tests/configs/testSetup.json` and `./tests/configs/testUnits.json`
- For an example with comments for just API validation see: `./tests/configs/noDbTestSetup.json` and `./tests/configs/noDbTestUnits.json`

## Schematics

### Overview

![Screenshot 2023-08-08 at 11 05 25 AM](https://github.com/getjoystick/witcher/assets/127026916/8e733301-7d4f-4860-860c-9960f5e44c2b)

At least two configs are required to run Witcher: the "root" config and a test units config with one or more API tests defined.

### Execution Logic

![Screenshot 2023-08-19 at 3 51 32 PM](https://github.com/getjoystick/witcher/assets/1041852/51924c9c-3ea5-4b55-b621-ff46ffb83862)

## The Test Setup "Root" Config

This is entry point / starting point of a test run. This should be a .json file in the directory where you want to run `npx witcher`.

```jsonc
{
  // REQUIRED: An array of Test Unit configuration file names. Should be in the same directory. Test units will be run in the order they are listed here.
  "testUnitsConfigs": ["testUnits.json"],
  // OPTIONAL: You can put any key:value pair here. They will be available in your test units. See the "Variables" section below for usage.
  "initialTestRunVariables": {
    "endpointRoot": "http://localhost:5001/",
    "apiKey": "${ env.WITCHER_VAR_API_KEY }" // Read secrets from environment variables: see "Environment Variables" below.
  },
  // OPTIONAL: You don't need this object if you don't want to check a database for side-effects.
  "databaseConnectionOptions": {
    "dbms": "postgresql", // We support "postgresql" or "mysql"
    "host": "YOUR DB HOST PATH",
    "port": 12345,
    "user": "YOUR DB USER NAME",
    "password": "YOUR DB PASSWORD",
    "database": "YOUR DB NAME",
    "ssl": true, // OPTIONAL: true requires TLS and verifies the server certificate against the system's trusted CAs (or against sslCertificatePath when given). false disables TLS. If not set, TLS is required (and verified) unless the database is on this machine (localhost, 127.x.x.x, ::1 or a socket path).
    "sslCertificatePath": "./ca-certificate.cert" // OPTIONAL: If you need to use an SSL certificate. Path is relative to the root directory.
  },
  "testRunnerOptions": {
    // OPTIONAL. All params below are optional.
    "requestTimeoutMs": 30000, // OPTIONAL: fail a request that has not answered after this many milliseconds. Default 30000.
    // OPTIONAL. All params below are false by default if not set.
    "debugResponseOptions": {
      "showRequestErrors": false, // Show the error code, message, method and URL of a failed request (no response received).
      "showStatusCode": false, // Show the status code of the response.
      "showHeaders": false, // Show all of the headers of the response.
      "showBody": false // Show the full body of the response.
    }
  }
}
```

### Debug Options

- You can show details of a failed request (error code, message, method and URL) by setting `testRunnerOptions.debugResponseOptions.showRequestErrors`.
- You can show the full response status code, headers and body by setting the options in the Test Setup config `testRunnerOptions.debugResponseOptions` object. Reference testSetup.json for usage.
- Witcher keeps secrets out of its output, debug output included. The Joystick API key, values of `${ env.WITCHER_VAR_* }` variables, the secrets file's `initialTestRunVariables` (including nested values) and database user, password and certificate, and variables set with `"sensitive": true` are replaced with `[redacted]` wherever Witcher would print them. Values shorter than 8 characters are not treated as secrets. Every `WITCHER_VAR_*` value is treated as a secret, so a non-secret value there (such as a base URL) is redacted too. Response headers that carry credentials (`authorization`, `cookie`, `set-cookie`, and names containing `api-key`, `token`, `secret`, `password` or `session`) are always shown as `[redacted]`.
- Witcher does not register these values with GitHub Actions' log masking, so later steps of a CI job can still print them. Store them as GitHub secrets, which GitHub masks everywhere.

## The Secrets Config

If you want to share the original Setup Config with other developers, but don't want to share your secrets, you can put them in a separate file.
This file should be in the `./secrets` folder with the `.json` extension.
It may contain only the keys shown below (and `$schema`); any other key, such as a misspelt `databaseConnectionOption`, is rejected, naming the key.

```jsonc
{
  "databaseConnectionOptions": {
    "dbms": "postgresql", // We support "postgresql" or "mysql"
    "host": "YOUR DB HOST PATH",
    "port": 12345,
    "user": "YOUR DB USER NAME",
    "password": "YOUR DB PASSWORD",
    "database": "YOUR DB NAME",
    "ssl": true, // OPTIONAL: true requires TLS and verifies the server certificate against the system's trusted CAs (or against sslCertificatePath when given). false disables TLS. If not set, TLS is required (and verified) unless the database is on this machine (localhost, 127.x.x.x, ::1 or a socket path).
    "sslCertificatePath": "./ca-certificate.cert" // OPTIONAL: If you need to use an SSL certificate. Path is relative to the /secrets directory.
  },
  // OPTIONAL: merged into initialTestRunVariables of the setup config, key by key (values here win).
  "initialTestRunVariables": {
    "cmsApiKey": "YOUR API KEY"
  }
}
```

## The Test Units Config

This should be a .json file that is in the same folder as your root config.

```jsonc
{
  "testUnits": [] // An array of Test Units: see "A Single Test Unit" below.
}
```

### A Single Test Unit

![Screenshot 2023-08-19 at 3 45 11 PM](https://github.com/getjoystick/witcher/assets/1041852/f3d0c4b1-fb54-4170-b6ec-fcd982984f1a)

This is one Test Unit. It goes inside the "testUnits" array of the Test Units config.

```jsonc
{
  "name": "Create a Widget",
  "description": "Create a new widget for ${ productId }",
  "waitForMs": 1000,
  "endpointDetails": {
    "url": "${ endpointRoot }/product/${ productId }/widget/witcher-widget-${ random.hash }",
    "method": "POST",
    "headers": {
      "Content-Type": "application/json",
      "Authorization": "Bearer ${ accessToken }"
    },
    "body": {
      "data": "{\"widgetName\": \"Auto Test Widget ${ random.hash }\", \"widgetDescription\": \"A fine widget.\"}",
      "description": "Auto Test Config ${ random.hash }"
    }
  },
  "validation": {
    "statusCode": 200,
    "tablesToCheck": [
      {
        "tableName": "Widgets",
        "expectedRowCountChange": 1,
        "rowChecks": [
          {
            "queryFilter": {
              "widgetSlug": "witcher-widget-${ random.hash }"
            },
            "rowCountAssertion": "value = 1",
            "columnChecks": {
              "productId": "value = '${ productId}'"
            }
          }
        ]
      },
      {
        "tableName": "ChangeLog",
        "expectedRowCountChange": 1
      }
    ],
    "assertions": [
      {
        "path": "responseBody.widgetName",
        "assertion": "value = 'Auto Test Widget ${ random.hash }'"
      },
      {
        "path": "responseBody.widgetSlug",
        "assertion": "value = 'witcher-widget-${ random.hash }'"
      }
    ]
  },
  "variablesToSet": [
    {
      "variableName": "widgetId",
      "path": "responseBody.id"
    },
    {
      "variableName": "widgetSlug",
      "path": "responseBody.widgetSlug"
    }
  ]
}
```

## Editor Autocompletion

Witcher ships a JSON Schema for each kind of config file. Add a `"$schema"` key at the top of a config to get autocompletion and validation as you type in VS Code, JetBrains IDEs and other editors that support JSON Schema. Witcher ignores this key when it runs.

If `witcher` is installed in your project (`npm i -D witcher`), point at the files in `node_modules`:

```jsonc
{
  "$schema": "./node_modules/witcher/schemas/test-units.schema.json",
  "testUnits": []
}
```

```jsonc
{
  "$schema": "./node_modules/witcher/schemas/setup.schema.json",
  "testUnitsConfigs": ["testUnits.json"]
}
```

The path is relative to the config file, so a secrets config in `./secrets` uses `"../node_modules/witcher/schemas/secrets.schema.json"`. If you run Witcher with `npx witcher` and have no `node_modules` copy, use the published files instead, such as `https://unpkg.com/witcher/schemas/test-units.schema.json` (add `@<version>` after `witcher` to pin a version).

## Variables

### Setting Variables

- Variables can be set using the "initialTestRunVariables" object in the setup config, or using any body or header parameter from a response to any test.
- Variables set in initialTestRunVariables are available immediately to any test.
- Variables set in Test Unit are only available after they are set; then can be used in any Test Units that come after.

You can set variables that can be used in subsequent tests using data from any part of the body or header of an API response. See the `variablesToSet` array in the below example. Use `responseBody` or `responseHeader` as the start of your path. Here are some examples of setting variables based on a response from an API call.

```jsonc
{
  "variablesToSet": [
    {
      "path": "responseBody", // The entire response body
      "variableName": "myResponseBody"
    },
    {
      "path": "responseBody[0].someNumber",
      "variableName": "myNumber"
    },
    {
      "path": "responseBody[1].brand.name",
      "variableName": "myBrandName"
    },
    {
      "path": "responseBody.1.myArray.2.title", // same as responseBody[1].myArray[2].title. Either notation works.
      "variableName": "myTitle"
    },
    {
      "path": "responseHeader.some-header",
      "variableName": "myResponseHeader"
    },
    {
      "path": "responseBody.accessToken",
      "variableName": "accessToken",
      "sensitive": true // OPTIONAL: never print the value; it is shown as [redacted] in all output.
    }
  ]
}
```

### Using Variables

- Anywhere within the test unit, you can use this pattern `${ myVar }` to use a variable you have previously set.
- The Test Unit must still validate as JSON, so variable declarations must be used within strings. They can be used as keys as well!
- For numbers or boolean types, declare the type inside the curly brackets with immediately enclosing double quotes: `"myNumber": "${ someId : number }"` -> OUTPUT `"myNumber": 123`.
- `"myString": "Doing something with ${ myVar }!!"` is valid
- `"myNumber": "${ random.number : number }"` is valid
- `"myBoolean": "${ myBoolean : boolean }"` is valid
- Spaces are optional: `"${myNumber:number}"` is the same as `"${ myNumber : number }"`. Variable names cannot contain `:`.

```jsonc
{
  "endpointDetails": {
    "url": "${ endpointRoot }/product/${ productId }/widget/witcher-widget-${ random.hash }",
    "method": "POST",
    "timeoutMs": 5000, // OPTIONAL: request timeout for this test unit in milliseconds. Overrides testRunnerOptions.requestTimeoutMs.
    "headers": {
      "Content-Type": "application/json",
      "Authorization": "Bearer ${ accessToken }"
    },
    "body": {
      "data": "{\"widgetName\": \"Auto Test Widget ${ random.hash }\", \"widgetDescription\": \"A fine widget.\"}",
      "title": "My widget title: ${ myTitle }",
      "myNumber": "${myNumber : number }", // If you declare a type, and it is immediately surrounded by double quotes: will rendered as "myNumber": 123
      "myBoolean": "${myNumber : boolean }" // If you declare a type, and it is immediately surrounded by double quotes: will rendered as "myBoolean": true/false
    }
  }
}
```

### Special Variables

There are some special variables you can use.

- `${ random.hash }` Will insert a random 6 character hash of lowercase letters and digits. The hash will be the same for any Test Unit but will be different for different Test Units.
- `${ random.number }` Will insert a random number between 0-10000. The number will be the same for any Test Unit but will be different for different Test Units.
- `${ testRunHash }` Will insert a hash that represents the current full test run. It will be the same everywhere you use it during one test run.
- `${ dateTime.now }` Will insert the current UTC date and time in ISO 8601 format, for example `2026-11-30T07:54:41Z`.

### Environment Variables

Keep API keys and tokens for the services you test out of your configs (which everyone with access to them, for example on Joystick, can read) by reading them from environment variables:

- `${ env.WITCHER_VAR_NAME }` inserts the environment variable `WITCHER_VAR_NAME`. Only variables whose names start with `WITCHER_VAR_` can be read, so a config cannot read other secrets on the machine, such as `GITHUB_TOKEN`.
- Use them in test units, or in `initialTestRunVariables` of the setup config or the secrets file, to define a variable once: `"cmsApiKey": "${ env.WITCHER_VAR_CMS_API_KEY }"`, then `"x-api-key": "${ cmsApiKey }"` in test units.
- Types work as for other variables: `"port": "${ env.WITCHER_VAR_PORT : number }"`; `: boolean` accepts `true` or `false`.
- If a referenced variable is unset or empty, the run fails before any request is sent: `Environment variable "WITCHER_VAR_CMS_API_KEY" is not set.`
- Values captured from responses are never read as references: a response containing `${ env.WITCHER_VAR_X }` is used as plain text.

```bash
WITCHER_VAR_CMS_API_KEY="$CMS_API_KEY" npx witcher local ./testSetup.json
```

## Database Checking

### With Database Checking

- Reference the information in testSetup.json and testUnits.json as you see fit for your endpoints and database.
- Supports a row count delta on any table. Will do a count on the designated tables before and after the test unit and compare the difference and if it matches what you expect.
- Supports checking value on any column with a query filter
- Supports checking all tables not explicitly mentioned have 0 row count changes (`tablesHaveNoUnexpectedRowCountChanges`). On MySQL this covers the connected database only.
- Supported databases: PostgreSQL and MySQL. Tested with PostgreSQL 17 and MySQL 8.4 LTS.
- **TLS is required by default for a database that is not on this machine**, and the server certificate is verified, so credentials never cross a network in plain text. For a database on another host without TLS (for example a Docker Compose service), set `"ssl": false`. `"ssl": false` always disables TLS, whatever `PGSSLMODE` says.
- Column values keep the type the database driver returns, and assertions compare strictly by type. Integer columns, including `bigint` when the value is exact, are numbers (`"value = 42"`). `numeric`/`decimal` columns are strings (`"value = '12.50'"`), so that no precision is lost.
- **MySQL 8 and later need TLS.** Their default login method (`caching_sha2_password`) only sends the password over an encrypted connection, so set `"ssl": true` (server certificate signed by a public CA) or `"sslCertificatePath"` (for example the server's own `ca.pem`). For MySQL, the certificate chain is verified but not the hostname.

### Without Database Checking

- Reference the information in noDbTestSetup.json and noDbTestUnits.json as you see fit for your endpoints.
- On the Test Setup config, `databaseConnectionOptions` is optional.
- On the Test Unit config, `TestUnit.validation.tablesToCheck` array is optional.

## Validation and Assertions

With Witcher, you can validate three things:

- Simple database row count deltas for before and after the API call
- Make assertions on the responseBody or responseHeader.
- Make row-level checks on single DB tables with a simple filter.

Simply add a `"validation"` object to the Test Unit. Usage reference below.

### Validation Usage Examples

```jsonc
{
  "validation": {
    // OPTIONAL: "statusCode"
    // If not set, will default to 200. You may have cases where non-200 is valid.
    // A code, or a list of codes, "NNN-NNN" ranges and "Nxx" status classes.
    // Valid examples: 200, [201, 204], ["201"], ["200-299"], ["2xx"], ["400-499", "200-299"], ["4xx", "5xx"]
    "statusCode": 400,

    // OPTIONAL: "tablesToCheck"
    // You must have a database configured in the Setup Config to use this feature.
    "tablesToCheck": [
      {
        "tableName": "MyTableName",
        "expectedRowCountChange": 1, // Will do a count on the table before and after the test unit and compare the difference.
        // OPTIONAL: rowChecks
        "rowChecks": [
          {
            // OPTIONAL: queryFilter. If not present, will return every check every row from the table.
            "queryFilter": {
              "widgetSlug": "witcher-widget-${ random.hash }" // the WHERE clause of a query. e.g. SELECT * from "MyTableName" WHERE "widgteSlug" = 'witcher-widget-${ random.hash }'
            },
            // OPTIONAL: rowCountAssertions. If not present, expecting row count > 0
            "rowCountAssertion": "value = 1", // make assertions on the count of rows that are returned.
            // OPTIONAL: columnChecks. Key:value pairs where the key is the column name and value is the assertion. If not present, no column checks will be performed.
            "columnChecks": {
              "productId": "value = '${ productId}'" // make assertions on the value in individual columns.
            }
          }
        ]
      },
      {
        "tableName": "MyOtherTableName",
        "expectedRowCountChange": -1
      }
    ],

    // OPTIONAL: "tablesHaveNoUnexpectedRowCountChanges"
    // This will check through all the db tables not explicitly defined in tablesToCheck and make sure row count changes for before and after the API call is 0.
    // The explicitly defined tables in "tablesToCheck" will use the expectedRowCountChange there.
    // If you have 12 tables, this will make 12 db calls before and again 12 calls after the API call.
    "tablesHaveNoUnexpectedRowCountChanges": true,

    // OPTIONAL: "assertions"
    "assertions": [
      {
        "path": "responseBody.name",
        "assertion": "exists" // a value at the path must exist.
      },
      {
        "path": "responseBody.name",
        "assertion": "typeof string" // "typeof [string, number, boolean, object, array, null]": the type of the value at the path must match the comparison.
      },
      {
        "path": "responseBody.name",
        "assertion": "value = 'myValue'" // "value [<,>,<=,>=,=,!=] X": the value at the path must match the comparison against X.
      },
      {
        "path": "responseBody.count",
        "assertion": "value >= 5" // Values are compared with their own type: <, >, <=, >= compare numbers with numbers and strings with strings, and "value = 42" does not match the string "42". A missing value fails every comparison, including "!=".
      },
      {
        "path": "responseBody.name",
        "assertion": "value = 'Hello, ${ myVar}'" // You can use variables previously set in assertions also.
      },
      {
        "path": "responseBody.array",
        "assertion": "length >= ${ someNumber }" // you can use variables in assertions!
      },
      {
        "path": "responseHeader.myHeader",
        "assertion": "value = 'hello'" // you can check headers as well.
      }
    ]
  }
}
```

## Sample Output

```
🐺⚔️  Welcome to Witcher API Test Runner!

Attempting "testSetup.json" as the config file....
Start Test Run..........................................................

💊💊💊💊💊 RUNNING TEST: Login 💊💊💊💊💊
🔗🔗🔗🔗🔗 POST http://localhost:5002/api/v1/user/login
✅ Login - Status Code Check Success! (Got 200 as expected default.)
🔧 'accessToken' SET AS: eyJhbGciOiJodHRwOi8v...

💊💊💊💊💊 RUNNING TEST: Login with wrong password 💊💊💊💊💊
🔗🔗🔗🔗🔗 POST http://localhost:5002/api/v1/user/login
✅ Login with wrong password - Status Code Check Success! (Got 400 as expected.)

💊💊💊💊💊 RUNNING TEST: Get Organizations and Products Tree 💊💊💊💊💊
🔗🔗🔗🔗🔗 GET http://localhost:5002/api/v1/organization/tree
✅ Get Organizations and Products Tree - Status Code Check Success! (Got 200 as expected default.)
🔧 'productContentId' SET AS: Wt200gpf
🔧 'productName' SET AS: Amazing Product 01

💊💊💊💊💊 RUNNING TEST: Get all Environments for a Product 💊💊💊💊💊
Get all environments for the product "Amazing Product 01" / Wt200gpf
🔗🔗🔗🔗🔗 GET http://localhost:5002/api/v1/product/Wt200gpf/env
✅ Get all Environments for a Product - Status Code Check Success! (Got 200 as expected default.)
🔧 'envContentId' SET AS: wLZH5rL0
🔧 'envName' SET AS: Dev01

💊💊💊💊💊 RUNNING TEST: Get tree for a given Environment 💊💊💊💊💊
🔗🔗🔗🔗🔗 GET http://localhost:5002/api/v1/product/Wt200gpf/env/wLZH5rL0/tree
✅ Get tree for a given Environment - Status Code Check Success! (Got 200 as expected default.)

💊💊💊💊💊 RUNNING TEST: Create a Folder 💊💊💊💊💊
Test Folder Description
🔗🔗🔗🔗🔗 POST http://localhost:5002/api/v1/product/Wt200gpf/env/wLZH5rL0/folders
✅ Create a Folder - Status Code Check Success! (Got 200 as expected default.)
🔧 'folderId' SET AS: 470
🗄️  Table 'ConfigFolders': Before: 198 After: 199
🗄️  ✅ Table 'ConfigFolders': row count changed by 1 as expected.
🗄️  Table 'ActionLogs': Before: 6790 After: 6791
🗄️  ✅ Table 'ActionLogs': row count changed by 1 as expected.
🗄️  ✅  🟦 All tables checked. No unexpected row count changes in any database tables.
🛂  ✅ Assertion Success! value = 33 for responseBody.productId.
🛂  ❌ Assertion Failed. responseBody.productId: Responded with number. Expecting response to equal string.

💊💊💊💊💊 RUNNING TEST: Delete a Folder 💊💊💊💊💊
Delete a folder from "Dev01" / wLZH5rL0
🔗🔗🔗🔗🔗 DELETE http://localhost:5002/api/v1/product/Wt200gpf/env/wLZH5rL0/folders/id/470
✅ Delete a Folder - Status Code Check Success! (Got 200 as expected default.)
🗄️  Table 'ConfigFolders': Before: 199 After: 198
🗄️  ✅ Table 'ConfigFolders': row count changed by -1 as expected.
🗄️  Table 'ActionLogs': Before: 6791 After: 6792
🗄️  ✅ Table 'ActionLogs': row count changed by 1 as expected.

💊💊💊💊💊 RUNNING TEST: Get Config from Web API 💊💊💊💊💊
Get the config!
🔗🔗🔗🔗🔗 POST http://localhost:5003/api/v1/config/auto-test-2lauob/dynamic
✅ Get Config from Web API - Status Code Check Success! (Got 200 as expected default.)

......................................................Finished!

   🐺⚔️  Test Report  🐺⚔️
   ------------------------------------
   📋  Total Tests.........8
   ✅  Successful Tests....7
   ❌  Failed Tests........1
   ------------------------------------
   ❌  Failed Tests:
   - Create a Folder
   ------------------------------------

```

---

Happy testing! Contributions welcome!
