# Witcher API Tester

![witcher-icon-250](https://github.com/getjoystick/witcher/assets/1041852/38a968f9-7e26-4cb7-8da0-e2027bb3018f)

Witcher is a small API tester that you control with configuration. It is easy to maintain. You write two JSON configs, and Witcher does the rest. There is no complex system to learn.

- Send API calls, then validate any part of the response header or body.
- Set variables from any part of the response body or header. Then use them in the test units that follow.
- After each API call, check a database for side effects (PostgreSQL or MySQL).
- Contributions are welcome!

<table>
  <tr>
    <td>✅</td>
    <td>Run Locally, Interactive Mode</td>
    <td>All configs stay on your machine. Witcher sends the API calls and database queries from your machine to the endpoints and databases that you specify.</td>
  </tr>
  <tr>
    <td>✅</td>
    <td>Use Configs Hosted on Joystick</td>
    <td>Witcher gets the configs from the <a href="https://www.getjoystick.com">Joystick</a> remote config service. Your whole team can keep them up to date, and every run uses the latest configs.</td>
  </tr>
  <tr>
    <td>✅</td>
    <td>Run in Non-Interactive Mode</td>
    <td>A good fit for a remote machine: one command does the full run. Use configs from the working directory, or get them from Joystick with an API key and a config Content ID.</td>
  </tr>
  <tr>
    <td>✅</td>
    <td>Run as GitHub Action</td>
    <td>The <a href="https://github.com/marketplace/actions/run-api-test-with-witcher">Witcher GitHub Action</a> fits into any GitHub Actions CI/CD pipeline, for API validation before or after a deployment. It can use configs that you push during the deployment, or get them from Joystick.</td>
  </tr>
</table>

# Prerequisites

- Node.js 22.13 or higher
- `npm`

# Installation

Use the `npx` command to run Witcher. `npx` downloads the latest version of Witcher and runs it. `npx` comes with npm, so you do not have to install it.

```bash
npx witcher
```

You can also install Witcher globally with `npm i -g witcher`. Then you can run `witcher` without `npx`.

> **Note**
> If you install Witcher globally, make sure that your `PATH` environment variable contains the
> folder where `npm` puts the binaries.

# TLDR; Jump Right In!

1. Download the two files in the `witcher-demo` folder of this repo.

2. Run `npx witcher` in the same directory as the two files. Press Enter again to keep the default options.

   ![Step 1](https://github.com/getjoystick/witcher/assets/1041852/5bca0f23-4108-49b0-9a52-711804b64426)

3. Select option 2 to run locally.

   ![Step 2](https://github.com/getjoystick/witcher/assets/1041852/318339e3-e061-4e36-a87a-7d1db5ecc73b)

4. For the setup config, select `demo-setup.json`.

   ![Step 3](https://github.com/getjoystick/witcher/assets/1041852/38c9974a-7f0a-482b-a99d-9e2f0f0bf2a6)

5. Continue without secrets. The demo does not check a database.

   ![Step 4](https://github.com/getjoystick/witcher/assets/1041852/6fa4e380-6a0e-483a-9083-9aea577fd1c4)

6. That's it! Witcher runs the test units and gives you a report.

   ![Step 5](https://github.com/getjoystick/witcher/assets/1041852/c46a58fc-5366-4760-b550-5947753eed6a)

# Set Up the Config Files

## Use Local Configs

Start from the templates `./tests/configs/testSetup.json` and `./tests/configs/testUnits.json`. Their comments help you. Change them to fit your API.

## Use Configs Hosted on Joystick

[Joystick](https://www.getjoystick.com/) is a remote configuration service. If Witcher uses configs hosted on Joystick, your whole team can work on the test configs together. Everyone can see the configs that Witcher runs, and can update them immediately.

### First-Time Setup

1. [Create an account](https://app.getjoystick.com/) on Joystick.
2. In Joystick, find or create an environment for your test configs.
3. [Add](https://docs.getjoystick.com/content-management-configs/) the test units config to Joystick:
   1. On the environment page, click **Create config**.
   2. Paste the contents of `./tests/configs/testUnits.json` into the editor.
   3. Change the config to fit your API.
   4. In the **Content ID** field, type a name for the config (for example, `testsuite-dev-billing`).
   5. Click **Save**.
4. Add the setup config:
   1. Click **Create config**.
   2. Paste the contents of `./tests/configs/testSetup.json` into the editor.
   3. Change the setup config to fit your API.
   4. In `testUnitsConfigs`, write the Content ID of the test units config from step 3.
   5. In the **Content ID** field, type a name for the setup config (for example, `testsetup-dev`).
   6. Click **Save**.

# Run in Interactive Mode

## Use Local Configs

1. Run `npx witcher`.
2. Set the options:
   - `Interactive`: pause after each test unit.
   - `Ask what to do when a test unit fails` (on by default): see [When a Test Unit Fails](#when-a-test-unit-fails). If you turn it off, all test units run.
3. For the data source, choose `File on your computer`.
4. Select a file in the current working directory.
5. Optional: select a secrets file for the database connection from the `./secrets` folder.

## When a Test Unit Fails

A failed test unit does not stop the run. Witcher asks what to do next:

- **Skip it and continue** (the default, so you can press Enter): run the next test units, and ask again at the next failure.
- **Continue, and do not ask again**: run all remaining test units without a question.
- **Stop the run**: show the report now. The report lists the test units that did not run.

At the end of the run, the report lists all test units that failed. Under each one, it shows why that test unit failed, for example:

```text
   ❌  Failed Tests:
   - Create widget
       Error: Create widget - Status Code Check Failed! (Expected: 201 | Got: 500)
   - Get widget
       Assertion Failed for "responseBody.name": Responded with null (null). Expecting "Widget" (string).
```

Thus you can find all failures, and their causes, in one run. You do not have to scroll up through the output.

### Rerun Only the Failed Test Units

After a run with failed test units, Witcher asks if you want to rerun. Select **Yes, only the N failed test units** to run only those test units. This is useful when you fix a test unit in its config and want to check the fix quickly.

A rerun of the failed test units:

- Loads the configs again, so it uses your changes.
- Uses the variables that the last run ended with: for example, a token from a login test unit, and the same `testRunHash`. Thus a test unit can still use the values that earlier test units set.
- Does not reset the data that the last run changed. For example, if a failed test unit moved a folder, the folder stays moved. Thus a test unit that changes data can fail for a different reason on a rerun. To start from a clean state, select **Yes, all test units**.

If you rename a failed test unit, Witcher cannot find it, and does not rerun it. This option is available only when you run Witcher interactively.

## Use Configs Hosted on Joystick

1. Run `npx witcher`.
2. Set the options:
   - `Interactive`: pause after each test unit.
   - `Ask what to do when a test unit fails` (on by default): see [When a Test Unit Fails](#when-a-test-unit-fails). If you turn it off, all test units run.
3. For the data source, choose `Joystick`.
4. If this is your first time, type a name for the environment and its API key. The API key is in the environment settings on Joystick.
5. Paste the Content ID of the setup config from the first-time setup.
6. Optional: select a secrets file from the `./secrets` folder.

Witcher stores the environment data on your machine, in `homeDirectory + "/.witcher/.joystick.json"`. When you run `witcher` again, you can select an existing profile. The file contains your API keys, so Witcher makes it readable only by you (the directory is `0700`, the file `0600`).

# Run in CI (Non-Interactive Mode)

## In GitHub Actions

For GitHub Actions, see the [documentation](https://github.com/marketplace/actions/run-api-test-with-witcher) of the Witcher GitHub Action.

## In Other CI Environments

In non-interactive mode, you give all parameters as CLI arguments.
For the list of options, see the `--help` output.

```bash
npx witcher --help
```

A typical command for a local config:

```bash
npx witcher local ./testWebServerSetup.json --secret ./path/to/secret.json

# Stop at the first test unit that fails (by default, all test units run and the report lists every failure):
npx witcher local ./testWebServerSetup.json --stop-on-failure
```

For a config hosted on Joystick, put the API key in the `WITCHER_API_KEY` environment variable (for example, from a CI secret):

```bash
WITCHER_API_KEY="$JOYSTICK_API_KEY" npx witcher joystick --configId 'test-webserver-setup' --secret ./path/to/secret.json

# Or use an environment saved in interactive mode (~/.witcher/.joystick.json), by name:
npx witcher joystick --profile dev1 --configId 'test-webserver-setup'
```

Witcher gets the API key from these sources:

1. `--apiKey` or `--profile`. Do not use both: that is an error.
2. If you use neither, the `WITCHER_API_KEY` environment variable.

> **Caution**
> Do not use `--apiKey 'xxxxxxxxxxx'` if you can avoid it. A key on the command line goes into the shell history, and other users can see it in process lists.

### Exit Codes

| Code | Meaning                                                                                                                                                                                                                                                                                                                                                                                                |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `0`  | All test units that ran passed.                                                                                                                                                                                                                                                                                                                                                                        |
| `1`  | One or more test units failed.                                                                                                                                                                                                                                                                                                                                                                         |
| `2`  | Witcher could not do the run. The cause is one of these: a usage error (unknown command or option, missing argument); no Joystick API key; a config that Witcher cannot load or that is not valid (this includes an unset `WITCHER_VAR_*` variable); a database that is not supported or that Witcher cannot reach; a report file that Witcher cannot write; a run that exited before it was complete. |

### Test Reports for CI

To also write a report, add `--reporter junit` or `--reporter json`, with `--output <file>`. The report lists each test unit with these data:

- The test units config (as the suite)
- The status: `passed`, `failed` or `skipped`
- The duration
- The failure messages

If Witcher cannot do the run, it still writes the report, with the reason. The report redacts secrets in the same way as the console output.

```bash
npx witcher local ./testSetup.json --reporter junit --output reports/witcher.xml
```

Most CI test views show JUnit reports. For example, in GitHub Actions:

```yaml
- run: npx witcher local ./testSetup.json --reporter junit --output reports/witcher.xml
- uses: mikepenz/action-junit-report@v5
  if: always()
  with:
    report_paths: reports/witcher.xml
```

### Colour

Witcher colours the output only when the output goes to a terminal. To turn colour off, use `--no-color` or set the `NO_COLOR` environment variable.

# Notes and Details

- Witcher supports PostgreSQL and MySQL databases. You can extend it to support other databases.
- Witcher needs two kinds of config: a setup config (also called the "root" config) and one or more test units configs. The setup config can refer to one or more test units configs.
- For an example with comments that checks a PostgreSQL database, see `./tests/configs/testSetup.json` and `./tests/configs/testUnits.json`.
- For an example with comments that does only API validation, see `./tests/configs/noDbTestSetup.json` and `./tests/configs/noDbTestUnits.json`.

## Schematics

### Overview

![Screenshot 2023-08-08 at 11 05 25 AM](https://github.com/getjoystick/witcher/assets/127026916/8e733301-7d4f-4860-860c-9960f5e44c2b)

To run Witcher, you need at least two configs: the setup config and a test units config with one or more test units.

### Execution Logic

![Screenshot 2023-08-19 at 3 51 32 PM](https://github.com/getjoystick/witcher/assets/1041852/51924c9c-3ea5-4b55-b621-ff46ffb83862)

## The Setup Config

The setup config is the start point of a run. Put it as a .json file in the directory where you run `npx witcher`.

```jsonc
{
  // REQUIRED: An array of test units config file names, in the same directory. Witcher runs the test units in the order of this list.
  "testUnitsConfigs": ["testUnits.json"],
  // OPTIONAL: Any key:value pairs. Your test units can use them. See "Variables" below.
  "initialTestRunVariables": {
    "endpointRoot": "http://localhost:5001/",
    "apiKey": "${ env.WITCHER_VAR_API_KEY }" // Read secrets from environment variables. See "Environment Variables" below.
  },
  // OPTIONAL: Use this object only if you check a database for side effects.
  "databaseConnectionOptions": {
    "dbms": "postgresql", // "postgresql" or "mysql"
    "host": "YOUR DB HOST PATH",
    "port": 12345,
    "user": "YOUR DB USER NAME",
    "password": "YOUR DB PASSWORD",
    "database": "YOUR DB NAME",
    "ssl": true, // OPTIONAL: true requires TLS and verifies the server certificate against the trusted CAs of the system (or against sslCertificatePath, if set). false disables TLS. If not set, TLS is required and verified, unless the database is on this machine (localhost, 127.x.x.x, ::1 or a socket path).
    "sslCertificatePath": "./ca-certificate.cert" // OPTIONAL: The path to an SSL certificate, if you need one. The path is relative to the root directory.
  },
  "testRunnerOptions": {
    // OPTIONAL. All parameters below are optional.
    "requestTimeoutMs": 30000, // OPTIONAL: A request with no response fails after this number of milliseconds. Default 30000.
    // OPTIONAL. All parameters below are false if not set.
    "debugResponseOptions": {
      "showRequestErrors": false, // Show the error code, message, method and URL of a failed request (no response).
      "showStatusCode": false, // Show the status code of the response.
      "showHeaders": false, // Show all headers of the response.
      "showBody": false // Show the full body of the response.
    }
  }
}
```

### Debug Options

- To show the details of a failed request (error code, message, method and URL), set `testRunnerOptions.debugResponseOptions.showRequestErrors`.
- To show the full response status code, headers and body, set the options in the `testRunnerOptions.debugResponseOptions` object of the setup config. See testSetup.json for an example.
- Witcher keeps secrets out of all output, debug output included. Where Witcher would print one of these values, it prints `[redacted]`:
  - The Joystick API key
  - The values of `${ env.WITCHER_VAR_* }` variables
  - The `initialTestRunVariables` of the secrets file (nested values included)
  - The database user, password and certificate of the secrets file
  - Variables set with `"sensitive": true`
- Witcher does not treat values shorter than 8 characters as secrets.
- Witcher treats every `WITCHER_VAR_*` value as a secret. Thus it also redacts a value there that is not secret, such as a base URL.
- Witcher always shows these response headers as `[redacted]`, because they carry credentials: `authorization`, `cookie`, `set-cookie`, and names that contain `api-key`, `token`, `secret`, `password` or `session`.
- Witcher does not register these values with the log masking of GitHub Actions. Thus later steps of a CI job can still print them. Store them as GitHub secrets: GitHub masks those everywhere.

## The Secrets File

You can put your secrets in a separate file. Then you can share the setup config with other developers and keep your secrets private.
Put the secrets file in the `./secrets` folder, with the `.json` extension.
The secrets file can contain only the keys below (and `$schema`). Witcher rejects any other key, such as a misspelt `databaseConnectionOption`, and shows the key name.

```jsonc
{
  "databaseConnectionOptions": {
    "dbms": "postgresql", // "postgresql" or "mysql"
    "host": "YOUR DB HOST PATH",
    "port": 12345,
    "user": "YOUR DB USER NAME",
    "password": "YOUR DB PASSWORD",
    "database": "YOUR DB NAME",
    "ssl": true, // OPTIONAL: true requires TLS and verifies the server certificate against the trusted CAs of the system (or against sslCertificatePath, if set). false disables TLS. If not set, TLS is required and verified, unless the database is on this machine (localhost, 127.x.x.x, ::1 or a socket path).
    "sslCertificatePath": "./ca-certificate.cert" // OPTIONAL: The path to an SSL certificate, if you need one. The path is relative to the /secrets directory.
  },
  // OPTIONAL: Witcher merges these into initialTestRunVariables of the setup config, key by key. If a key is in both, the value here wins.
  "initialTestRunVariables": {
    "cmsApiKey": "YOUR API KEY"
  }
}
```

## The Test Units Config

Put the test units config as a .json file in the same folder as the setup config.

```jsonc
{
  "testUnits": [] // An array of test units. See "A Single Test Unit" below.
}
```

### A Single Test Unit

![Screenshot 2023-08-19 at 3 45 11 PM](https://github.com/getjoystick/witcher/assets/1041852/f3d0c4b1-fb54-4170-b6ec-fcd982984f1a)

This is one test unit. Put it in the "testUnits" array of the test units config.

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

Witcher includes a JSON Schema for each kind of config file. To get autocompletion and validation while you type, add a `"$schema"` key at the top of a config. This works in VS Code, JetBrains IDEs and other editors that support JSON Schema. Witcher ignores this key during a run.

If `witcher` is installed in your project (`npm i -D witcher`), use the files in `node_modules`:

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

The path is relative to the config file. For example, a secrets file in `./secrets` uses `"../node_modules/witcher/schemas/secrets.schema.json"`. If you run Witcher with `npx witcher` and have no copy in `node_modules`, use the published files. For example, use `https://unpkg.com/witcher/schemas/test-units.schema.json`. To pin a version, add `@<version>` after `witcher`.

## Variables

### Set Variables

- You can set variables in two ways:
  - In the `initialTestRunVariables` object of the setup config
  - From any body or header parameter of the response to a test unit
- Variables in `initialTestRunVariables` are available to all test units from the start.
- A variable that a test unit sets is available only after the test unit sets it. All test units after that can use it.

To set a variable from an API response, use the `variablesToSet` array, as in the example below. Start the path with `responseBody` or `responseHeader`. The test units that follow can then use the variable.

```jsonc
{
  "variablesToSet": [
    {
      "path": "responseBody", // The full response body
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
      "path": "responseBody.1.myArray.2.title", // The same as responseBody[1].myArray[2].title. Both notations work.
      "variableName": "myTitle"
    },
    {
      "path": "responseHeader.some-header",
      "variableName": "myResponseHeader"
    },
    {
      "path": "responseBody.accessToken",
      "variableName": "accessToken",
      "sensitive": true // OPTIONAL: Never print the value. All output shows it as [redacted].
    }
  ]
}
```

### Set Variables from the Database

An API often returns a content ID, but other tables use the numeric database ID as a foreign key. To read a value from a database row, add `"source": "db"` to a `variablesToSet` entry. A database must be set in the setup config.

```jsonc
{
  "variablesToSet": [
    {
      "path": "responseBody.contentId",
      "variableName": "contentId"
    },
    {
      "variableName": "envId",
      "source": "db", // Read the value from the database, not from the response.
      "tableName": "Environments",
      "schemaName": "public", // OPTIONAL
      "queryFilter": { "ContentId": "${ contentId }" }, // Must match exactly one row. See "Filters" below.
      "column": "Id" // The column to read.
    }
  ]
}
```

- Witcher reads the value after the request, and only if the status code check passes.
- The filter must match exactly one row, and the value must not be `null`. If not, the test unit fails, and the message tells you why.
- The value keeps its database type. A `bigint` is a number, so `"${ envId : number }"` works.
- Witcher sets the entries in list order. An entry can use a variable that an earlier entry of the same test unit sets. In the example, the second entry uses `contentId` from the response.
- `"sensitive": true` also works here.
- With `showBody` or `showHeaders` on, Witcher prints the response before it sets the variables. If a sensitive entry comes after a database entry (or after an entry that fails), Witcher cannot know its value yet, so it hides that response's body and headers.

### Use Variables

- To use a variable that you set before, write `${ myVar }` anywhere in the test unit.
- The test unit must stay valid JSON, so put variable references inside strings. You can use them in keys too!
- For a number or a boolean, declare the type inside the curly brackets, and put the reference directly inside double quotes: `"myNumber": "${ someId : number }"` -> OUTPUT `"myNumber": 123`.
- These examples are valid:
  - `"myString": "Doing something with ${ myVar }!!"`
  - `"myNumber": "${ random.number : number }"`
  - `"myBoolean": "${ myBoolean : boolean }"`
- Spaces are optional: `"${myNumber:number}"` is the same as `"${ myNumber : number }"`. Variable names cannot contain `:`.

```jsonc
{
  "endpointDetails": {
    "url": "${ endpointRoot }/product/${ productId }/widget/witcher-widget-${ random.hash }",
    "method": "POST",
    "timeoutMs": 5000, // OPTIONAL: The request timeout for this test unit, in milliseconds. Overrides testRunnerOptions.requestTimeoutMs.
    "headers": {
      "Content-Type": "application/json",
      "Authorization": "Bearer ${ accessToken }"
    },
    "body": {
      "data": "{\"widgetName\": \"Auto Test Widget ${ random.hash }\", \"widgetDescription\": \"A fine widget.\"}",
      "title": "My widget title: ${ myTitle }",
      "myNumber": "${myNumber : number }", // A declared type, directly inside double quotes. The output is "myNumber": 123
      "myBoolean": "${myBoolean : boolean }" // A declared type, directly inside double quotes. The output is "myBoolean": true/false
    }
  }
}
```

### Special Variables

You can use these special variables:

| Variable             | Value                                                                                                                              |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `${ random.hash }`   | A random 6-character hash of lowercase letters and digits. The hash is the same in one test unit, but different in each test unit. |
| `${ random.number }` | A random number between 0 and 10000. The number is the same in one test unit, but different in each test unit.                     |
| `${ testRunHash }`   | A hash for the current run. It is the same everywhere in one run.                                                                  |
| `${ dateTime.now }`  | The current UTC date and time in ISO 8601 format, for example `2026-11-30T07:54:41Z`.                                              |

### Environment Variables

Do not put API keys and tokens for the services that you test in your configs. All users with access to the configs can read them (for example, on Joystick). Read them from environment variables:

- `${ env.WITCHER_VAR_NAME }` inserts the value of the environment variable `WITCHER_VAR_NAME`. Witcher reads only variables whose names start with `WITCHER_VAR_`. Thus a config cannot read other secrets on the machine, such as `GITHUB_TOKEN`.
- You can use these references in test units. To define a variable one time, use them in `initialTestRunVariables` of the setup config or the secrets file. For example, set `"cmsApiKey": "${ env.WITCHER_VAR_CMS_API_KEY }"`, then use `"x-api-key": "${ cmsApiKey }"` in test units.
- Types work as for other variables: `"port": "${ env.WITCHER_VAR_PORT : number }"`. The `: boolean` type accepts `true` or `false`.
- If a referenced variable is not set or is empty, the run fails before Witcher sends a request. The message is: `Environment variable "WITCHER_VAR_CMS_API_KEY" is not set.`
- Witcher never reads values from responses as references. If a response contains `${ env.WITCHER_VAR_X }`, Witcher uses it as plain text.

```bash
WITCHER_VAR_CMS_API_KEY="$CMS_API_KEY" npx witcher local ./testSetup.json
```

## Database Checking

### With Database Checking

- Use testSetup.json and testUnits.json as a reference for your endpoints and database.
- Row count change: Witcher counts the rows in the tables that you specify, before and after the test unit. Then it compares the difference with the value that you expect. To count only the rows that your test unit is about, add a `countFilter`. See "Scoped Row Counts" below.
- Column values: Witcher can check the value in any column, with a query filter.
- No unexpected changes: Witcher can check that the row counts of all other tables do not change (`tablesHaveNoUnexpectedRowCountChanges`). On MySQL, this check covers only the connected database.
- Supported databases: PostgreSQL and MySQL. Tested with PostgreSQL 17 and MySQL 8.4 LTS.
- **TLS is required by default for a database that is not on this machine.** Witcher also verifies the server certificate, so credentials never go across a network in plain text. For a database on another host without TLS (for example, a Docker Compose service), set `"ssl": false`. `"ssl": false` always disables TLS, whatever the value of `PGSSLMODE`.
- Column values keep the type that the database driver returns, and assertions compare strictly by type:
  - Integer columns are numbers (`"value = 42"`). This includes `bigint`, when the value is exact.
  - `numeric`/`decimal` columns are strings (`"value = '12.50'"`), so that no precision is lost.
- **MySQL 8 and later need TLS.** Their default login method (`caching_sha2_password`) sends the password only over an encrypted connection. If you use MySQL 8 or later, set one of these:
  - `"ssl": true`, if a public CA signed the server certificate.
  - `"sslCertificatePath"`, for example to the server's own `ca.pem`.

  For MySQL, Witcher verifies the certificate chain, but not the hostname.

### Scoped Row Counts

Without a filter, Witcher counts all rows of the table. If a different process writes to the table during the request, the count is incorrect and the test unit fails. Such a process can be another Witcher run, a person in the CMS, or a background job. Thus suites with whole-table counts must run one at a time, on a quiet server.

Add a `countFilter` to count only the rows that match it, before and after the request:

```jsonc
{
  "validation": {
    "tablesToCheck": [
      {
        "tableName": "ActionLogs",
        "countFilter": { "EnvironmentId": "${ envId : number }" }, // Count only the logs of this environment.
        "expectedRowCountChange": 1
      }
    ]
  }
}
```

- `countFilter` needs `expectedRowCountChange`.
- You can put the same table in `tablesToCheck` two times, with different filters.
- Without `countFilter`, the count is the whole table, as before.

**Filter on something that only your test unit has.** A filter isolates your test unit only if no other process can add rows that match it. These are good filters:

- The ID of something that this run made, for example the ID of an environment (see "Set Variables from the Database").
- A name that contains `${ testRunHash }`: `{ "Name": { "like": "%${ testRunHash }%" } }`.

A time filter (`"CreatedAt": { ">=": "..." }`) or "ID greater than the last ID" does not isolate your test unit. Rows that other processes add also match.

The filter uses only the variables that are set before the test unit starts. If the test unit makes the row, filter on a value that you know before the request, for example a name from the request body.

#### Filters

`countFilter`, `rowChecks[].queryFilter` and database variables use the same filters. Each key is a column name. Each value is a condition. All conditions must be true.

| Condition                           | Rows that match                                       |
| ----------------------------------- | ----------------------------------------------------- |
| `"abc"`, `42` or `true`             | The column is equal to the value.                     |
| `null`                              | The column is `NULL`.                                 |
| `{ "!=": "abc" }`                   | The column is not equal to the value, and not `NULL`. |
| `{ "!=": null }`                    | The column is not `NULL`.                             |
| `{ ">": 5 }`, `">="`, `"<"`, `"<="` | The comparison is true. Use a number or a string.     |
| `{ "like": "AutoTest-%" }`          | The column matches the SQL `LIKE` pattern.            |
| `{ ">=": 10, "<": 20 }`             | All the operators in the object are true.             |

- Witcher always sends values as query parameters. A value cannot change the query.
- Witcher does not convert values. The database converts them to the column type. On an integer column, `"42"` and `42` find the same rows.
- On MySQL, do not compare a text column with a number. MySQL converts the text to a number, so `"Name": 0` matches all names that do not start with a digit. Use a string.
- `like`: `%` matches any text, and `_` matches one character. PostgreSQL compares upper and lower case as different. MySQL usually does not (this depends on the collation).
- Values that are read back from the database keep strict types in assertions, as before.

#### Scoped Counts with tablesHaveNoUnexpectedRowCountChanges

You can use `tablesHaveNoUnexpectedRowCountChanges` together with `countFilter`. A table in `tablesToCheck` uses only its own check. All other tables use whole-table counts. Thus `tablesHaveNoUnexpectedRowCountChanges` still fails when a different process writes to one of them. Do not use it in suites that run at the same time as other writers.

### Without Database Checking

- Use noDbTestSetup.json and noDbTestUnits.json as a reference for your endpoints.
- In the setup config, `databaseConnectionOptions` is optional.
- In the test unit, the `TestUnit.validation.tablesToCheck` array is optional.

## Validation and Assertions

Witcher can validate three things:

- The row count change of database tables, before and after the API call
- The responseBody or responseHeader, with assertions
- The row values in a single database table, with a filter

To validate, add a `"validation"` object to the test unit. See the examples below.

### Validation Examples

```jsonc
{
  "validation": {
    // OPTIONAL: "statusCode"
    // If not set, the default is 200. In some cases, a code other than 200 is valid.
    // Use a code, or a list of codes, "NNN-NNN" ranges and "Nxx" status classes.
    // Valid examples: 200, [201, 204], ["201"], ["200-299"], ["2xx"], ["400-499", "200-299"], ["4xx", "5xx"]
    "statusCode": 400,

    // OPTIONAL: "tablesToCheck"
    // To use this feature, configure a database in the setup config.
    "tablesToCheck": [
      {
        "tableName": "MyTableName",
        "expectedRowCountChange": 1, // Witcher counts the rows before and after the test unit, and compares the difference.
        // OPTIONAL: countFilter. Count only the rows that match. If not set, Witcher counts the whole table. See "Scoped Row Counts".
        "countFilter": {
          "widgetSlug": { "like": "witcher-widget-%${ testRunHash }%" }
        },
        // OPTIONAL: rowChecks
        "rowChecks": [
          {
            // OPTIONAL: queryFilter. If not set, the checks apply to all rows of the table. Operators work here too. See "Filters".
            "queryFilter": {
              "widgetSlug": "witcher-widget-${ random.hash }" // The WHERE clause of a query, for example: SELECT * from "MyTableName" WHERE "widgetSlug" = 'witcher-widget-${ random.hash }'
            },
            // OPTIONAL: rowCountAssertion. If not set, the row count must be more than 0.
            "rowCountAssertion": "value = 1", // An assertion on the number of rows that the query returns.
            // OPTIONAL: columnChecks. Key:value pairs: the key is the column name, and the value is the assertion. If not set, Witcher does no column checks.
            "columnChecks": {
              "productId": "value = '${ productId}'" // An assertion on the value in a column.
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
    // Witcher checks all database tables that are not in tablesToCheck. The row count of each table must not change during the API call.
    // The tables in "tablesToCheck" use their expectedRowCountChange (and countFilter, if set).
    // This check is not safe when other processes write to the database at the same time.
    // If you have 12 tables, Witcher makes 12 database calls before the API call, and 12 calls after it.
    "tablesHaveNoUnexpectedRowCountChanges": true,

    // OPTIONAL: "assertions"
    "assertions": [
      {
        "path": "responseBody.name",
        "assertion": "exists" // A value must exist at the path.
      },
      {
        "path": "responseBody.name",
        "assertion": "typeof string" // "typeof [string, number, boolean, object, array, null]": The type of the value at the path must match.
      },
      {
        "path": "responseBody.name",
        "assertion": "value = 'myValue'" // "value [<,>,<=,>=,=,!=] X": The value at the path must match the comparison with X.
      },
      {
        "path": "responseBody.count",
        "assertion": "value >= 5" // Witcher compares values with their own type. <, >, <=, >= compare numbers with numbers and strings with strings. "value = 42" does not match the string "42". A missing value fails all comparisons, "!=" included.
      },
      {
        "path": "responseBody.name",
        "assertion": "value = 'Hello, ${ myVar}'" // You can also use variables that you set before in assertions.
      },
      {
        "path": "responseBody.array",
        "assertion": "length >= ${ someNumber }" // Variables work here too!
      },
      {
        "path": "responseHeader.myHeader",
        "assertion": "value = 'hello'" // You can also check headers.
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

Happy testing! Contributions are welcome!
