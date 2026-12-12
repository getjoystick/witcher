import { fail } from "./output/testOutput.mjs";
// import the response type from axios since the global Response type won't work.
import DatabaseServiceInterface from "./services/db/databaseServiceInterface.mjs";
import { TableToCheck, DebugResponseOptions, ResponseVariable, DbVariable, TestConfig } from "./models/models.mjs";
import { describeFilter } from "./services/db/filter.mjs";
import { errorMessage } from "./errors.mjs";
import { AxiosResponse } from "axios";
import { isSensitiveHeader, redact, REDACTED, registerSecret } from "./redaction.mjs";
import { evaluateAssertion, parseAssertion, parseValue } from "./assertions.mjs";

type Path = (string | number)[];

// @inquirer/prompts rejects with an ExitPromptError when the user presses Ctrl+C.
export function isPromptExit(error: unknown): boolean {
  return error instanceof Error && error.name === "ExitPromptError";
}

// Variable names cannot contain ":", which separates the type: "${x:number}" is the same as "${ x : number }".
export const variableRegex = /\${\s*([^}\s:]+)\s*}/g;
// A whole string that is a typed variable, e.g. "${ count : number }".
export const typedVariableRegex = /^\${\s*([^}\s:]+)\s*:\s*(number|boolean)\s*}$/;
export const variableRegexFullSyntax = /\${\s*([^}\s:]+)(\s*:\s*(number|boolean))?\s*}/g;

// A random 6-character hash of lowercase letters and digits, for ${ random.hash } and ${ testRunHash }.
export const randomHash = (): string => {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  return Array.from({ length: 6 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
};
export class FetchUtils {
  /**
   * Navigates an object using a given path.
   *
   * @param obj The object to navigate.
   * @param path The path to navigate.
   * @returns The value at the given path, or `undefined` if the path is invalid.
   */
  private static getByPath(obj: unknown, path: Path): unknown {
    let current = obj;
    for (const component of path) {
      // A null or missing value along the path means there is no value, not an error.
      if (current === null || current === undefined) {
        return undefined;
      }
      current = (current as Record<string | number, unknown>)[component];
    }
    return current;
  }

  /**
   * Gets a value from a axios response object.
   *
   * @param axiosResponse The axios response object to get the value from.
   * @param path The path to the value. The path must start with either "responseHeader" or "responseBody".
   * If the path starts with "responseHeader", expecting only two parts. responseHeader.<headerName>
   * If the path starts with "responseBody", the value will be treated as a path within the response body JSON.
   * Either of the following paths are valid:
   * responseBody[1].a.b[0].c OR responseBody.1.a.b.0.c
   * @param assertPathExists if true - will throw an error if the path doesn't exist. If false - will return undefined if the path doesn't exist.
   * @returns The value at the given path, or `null` if the path is invalid.
   * @throws An error if the path type is invalid or if an undefined value is encountered during navigation of the response body.
   */
  static getValueFromResponseAndPath<T>(
    axiosResponse: AxiosResponse,
    path: string,
    assertPathExists: boolean,
  ): T | null {
    // check if the path string begins with "responseHeader" or "responseBody"
    const type = path.startsWith("responseHeader")
      ? "responseHeader"
      : path.startsWith("responseBody")
        ? "responseBody"
        : null;

    if (type === "responseHeader") {
      const parts = path.split(".");
      // Header names are case-insensitive (and Node lowercases them).
      const headerName = parts[1] ?? "";
      const headers = (axiosResponse.headers ?? {}) as Record<string, unknown>;
      const key = Object.keys(headers).find((name) => name.toLowerCase() === headerName.toLowerCase());
      const headerValue = key === undefined ? undefined : headers[key];
      if (headerValue === undefined || headerValue === null) {
        if (assertPathExists) {
          throw new Error(`Response header '${headerName}' is not present.`);
        }
        return undefined as unknown as T;
      }
      return headerValue as unknown as T;
    } else if (type === "responseBody") {
      // If the path starts with "responseBody", get the JSON response body and navigate to the specified path. Error will be thrown if the path is invalid.
      const responseBody = axiosResponse.data;
      const rootPath = "responseBody";

      // If it is just the "responseBody" as the path, then return the entire response body
      if (path === rootPath) return responseBody as unknown as T;
      //  Either of the following paths are valid:
      //  responseBody[1].a.b[0].c => ["responseBody", 1, "a", "b", 0, "c"]
      //  responseBody.1.a.b.0.c => ["responseBody", 1, "a", "b", 0, "c"]

      const pathComponents: Path = path.split(".").flatMap((component) => {
        const isDigit = /^\d+$/.test(component);
        const matchArrayComponent = component.match(/(.+)\[(\d+)\]/); // matching array name with index "abc[0]"

        if (isDigit) {
          // If the component is a number, parse it as an integer
          return parseInt(component, 10);
        } else if (matchArrayComponent) {
          // If the component is an array index, parse it as an array index
          return [matchArrayComponent[1], parseInt(matchArrayComponent[2], 10)];
        } else {
          return component;
        }
      });

      // console.log(pathComponents); // Debug

      // Remove the "responseBody" path component
      pathComponents.shift();

      let value: unknown;

      try {
        value = FetchUtils.getByPath(responseBody, pathComponents);
      } catch (error) {
        throw new Error(`No value found at '${path}'`, { cause: error });
      }
      // If the value in undefined throw an error
      if (assertPathExists && value === undefined) {
        throw new Error(`Value at path '${path}' is undefined`);
      }
      return value as T;
    } else {
      throw new Error(`Invalid path type '${type}'`);
    }
  }
}

export const responseLoggingAndDiagnostics = (
  testRunHash: string,
  testName: string,
  response: AxiosResponse,
  debugResponseOptions: DebugResponseOptions,
): void => {
  // TODO: Pass in the endpoint / request information as well so we have the complete info to log.

  const SHOW_BODY = debugResponseOptions.showBody;
  const SHOW_HEADERS = debugResponseOptions.showHeaders;
  const SHOW_STATUS = debugResponseOptions.showStatusCode;

  // TODO: Option to handle if response back is not JSON.
  // let responseBodyRaw = await response.text();
  // let responseBody = JSON.parse(responseBodyRaw);

  const responseBody = response.data;

  // if any of the constants above are true, emit a log
  if (SHOW_STATUS || SHOW_BODY || SHOW_HEADERS) {
    console.log(`🔍🔍🔍 ${testRunHash} - Diagnostic Information`);
  }

  if (SHOW_STATUS) {
    console.log(`\n🔍  ${testRunHash} - ${testName} Status: `, response.status);
  }

  if (SHOW_BODY) {
    console.log(`\n🔍  ${testRunHash} - ${testName} Body: `);
    console.log(responseBody);
  }

  if (SHOW_HEADERS) {
    console.log(`\n🔍  ${testRunHash} - ${testName} Headers: `);
    for (const [key, value] of Object.entries(response.headers)) {
      console.log(`🔍  ${key}: ${isSensitiveHeader(key) ? REDACTED : value}`);
    }
  }

  if (SHOW_STATUS || SHOW_BODY || SHOW_HEADERS) {
    console.log(`\n🔍🔍🔍 END Diagnostic Information\n`);
  }

  // TODO: Do something with the response header and body. Save to run log, etc
};

// Prints a variable that was just set. A sensitive value is registered as a secret and never printed.
const logVariableSet = (variableName: string, value: unknown, sensitive: boolean | undefined, suffix = "") => {
  if (sensitive) {
    // Not even a prefix: console redaction cannot match a truncated value.
    registerSecret(value);
    console.log(`📌 '${variableName}' SET AS: ${REDACTED}${suffix}`);
    return;
  }
  // Truncated to 20 characters. Redact before truncating: console redaction cannot match a truncated secret.
  // String(): a captured value may be null.
  const display = redact(String(value));
  const variableConsoleLogDisplay = display.length > 20 ? display.substring(0, 20) + "..." : display;
  console.log(`📌 '${variableName}' SET AS: ${variableConsoleLogDisplay}${suffix}`);
};

// a function that sets the testRunVariables using an AxiosResponse and a PathToVariableMap
export const setTestRunVariablesFromResponse = (
  testRunVariables: { [key: string]: unknown },
  pathToVariableMap: ResponseVariable[],
  response: AxiosResponse,
) => {
  for (const map of pathToVariableMap) {
    // if map.variableName is 'testRunHash' then do not set it. Reserved.
    if (map.variableName === "testRunHash") continue;

    testRunVariables[map.variableName] = FetchUtils.getValueFromResponseAndPath(response, map.path, true);
    logVariableSet(map.variableName, testRunVariables[map.variableName], map.sensitive);
  }
};

// Sets a variable from a column of the one row that matches the filter. The value keeps the driver's type (a bigint
// is a number when exact), so "${ id : number }" works. Throws if there is not exactly one row, or the value is null.
export const setTestRunVariableFromDb = async (
  testRunVariables: { [key: string]: unknown },
  variable: DbVariable,
  dbService: DatabaseServiceInterface | undefined,
): Promise<void> => {
  const { variableName, tableName, schemaName, queryFilter, column } = variable;
  if (variableName === "testRunHash") return;
  const prefix = `Variable '${variableName}':`;
  if (dbService === undefined) {
    throw new Error(
      `${prefix} reading a variable from the database needs databaseConnectionOptions in the setup config.`,
    );
  }
  // Two rows are enough to tell one matching row from several, however many the table holds.
  const rows = await dbService.getRowsByFilter(tableName, queryFilter, schemaName, 2);
  if (rows.length === 0) {
    throw new Error(`${prefix} no row in table '${tableName}' matches filter ${describeFilter(queryFilter)}.`);
  }
  if (rows.length > 1) {
    throw new Error(
      `${prefix} more than one row in table '${tableName}' matches filter ${describeFilter(queryFilter)}. ` +
        "The filter must match exactly one row.",
    );
  }
  if (!Object.hasOwn(rows[0], column)) {
    throw new Error(`${prefix} table '${tableName}' has no column '${column}'.`);
  }
  const value = rows[0][column];
  if (value === null || value === undefined) {
    throw new Error(`${prefix} column '${column}' is null in table '${tableName}'.`);
  }
  testRunVariables[variableName] = value;
  logVariableSet(variableName, value, variable.sensitive, ` (from table '${tableName}')`);
};

// The row counts taken before the request. listed[i] is the count for tablesToCheck[i] (with its countFilter), or
// undefined if that entry has no expectedRowCountChange. others holds the whole-table counts of every table, for
// tablesHaveNoUnexpectedRowCountChanges.
export type CountsBefore = {
  listed: (number | undefined)[];
  others: { tableName: string; schemaName?: string; count: number }[];
};

// "Table 'ActionLogs'" or "Table 'ActionLogs' with filter '{...}'", for messages.
const describeTable = (tableToCheck: Pick<TableToCheck, "tableName" | "countFilter">): string =>
  `Table '${tableToCheck.tableName}'` +
  (tableToCheck.countFilter ? ` with filter ${describeFilter(tableToCheck.countFilter)}` : "");

const countRowsOf = async (
  tableToCheck: TableToCheck,
  dbService: DatabaseServiceInterface,
  when: "before" | "after",
): Promise<number> => {
  try {
    return await dbService.countRows(tableToCheck.tableName, tableToCheck.schemaName, tableToCheck.countFilter);
  } catch (e) {
    throw new Error(
      `${describeTable(tableToCheck)}: could not count the rows ${when} the request: ${errorMessage(e)}`,
      {
        cause: e,
      },
    );
  }
};

export const countRowsBefore = async (
  validation: Pick<NonNullable<TestConfig["validation"]>, "tablesToCheck" | "tablesHaveNoUnexpectedRowCountChanges">,
  dbService: DatabaseServiceInterface,
): Promise<CountsBefore> => {
  const [listed, others] = await Promise.all([
    Promise.all(
      (validation.tablesToCheck ?? []).map((tableToCheck) =>
        tableToCheck.expectedRowCountChange === undefined ? undefined : countRowsOf(tableToCheck, dbService, "before"),
      ),
    ),
    validation.tablesHaveNoUnexpectedRowCountChanges ? dbService.countRowsForAllTables() : [],
  ]);
  return { listed, others };
};

export const checkTables = async (
  tablesToCheck: TableToCheck[] | undefined,
  countsBefore: CountsBefore,
  dbService: DatabaseServiceInterface,
): Promise<boolean> => {
  let allTablesPassed = true;
  let validateAllTables = false;

  // Check every explicitly listed table. rowChecks run whether or not a row count change is also expected.
  for (const [index, tableToCheck] of (tablesToCheck ?? []).entries()) {
    if (tableToCheck.expectedRowCountChange !== undefined) {
      const countBefore = countsBefore.listed[index];
      if (countBefore === undefined) {
        fail(`🗄️  ❌ ${describeTable(tableToCheck)}: no row count was recorded before the request.`);
        allTablesPassed = false;
      } else if (!(await checkTableRowCountDelta(tableToCheck, countBefore, dbService))) {
        allTablesPassed = false;
      }
    }

    if (tableToCheck.rowChecks !== undefined && !(await checkTableRows(tableToCheck, dbService))) {
      allTablesPassed = false;
    }
  }

  // Tables that were counted but not listed come from tablesHaveNoUnexpectedRowCountChanges: their count must not
  // change. A listed table (matched by name) is checked only by its own entry, with or without a countFilter.
  for (const tableCountBefore of countsBefore.others) {
    if (tablesToCheck?.some((t) => t.tableName === tableCountBefore.tableName)) {
      continue;
    }
    validateAllTables = true;
    if (
      !(await checkTableRowCountDelta(
        {
          tableName: tableCountBefore.tableName,
          schemaName: tableCountBefore.schemaName,
          expectedRowCountChange: 0,
        },
        tableCountBefore.count,
        dbService,
        false,
      ))
    ) {
      allTablesPassed = false;
    }
  }
  if (validateAllTables && allTablesPassed) {
    console.info(`🗄️  ✅  🟦 All tables checked. No unexpected row count changes in any database tables.`);
  }

  return allTablesPassed;
};

export const checkTableRows = async (
  tableToCheck: TableToCheck,
  dbService: DatabaseServiceInterface,
): Promise<boolean> => {
  let allRowsPassed = true;

  if (!tableToCheck.rowChecks) {
    throw new Error(`Table '${tableToCheck.tableName}' has no rowChecks defined.`);
  }

  for (const rowCheck of tableToCheck.rowChecks) {
    // Get rows from the DB that match the table name and the queryFilter. queryFilter is optional. If not passed, then all rows from the specified tableName are returned.
    const rows = await dbService.getRowsByFilter(tableToCheck.tableName, rowCheck.queryFilter, tableToCheck.schemaName);

    // Able to make an assertion on the count of rows that are returned.
    if (rowCheck?.rowCountAssertion !== undefined) {
      const message = `Table '${tableToCheck.tableName}': row count with filter '${JSON.stringify(
        rowCheck.queryFilter,
      )}' is '${rows.length}'. Expecting '${rowCheck.rowCountAssertion}'`;

      if (checkAssertion(`DB.${tableToCheck.tableName}.rowCount`, rows.length, rowCheck.rowCountAssertion, false)) {
        console.info(`🗄️  ✅ ${message}`);
      } else {
        fail(`🗄️  ❌ ${message}`);
        allRowsPassed = false;
      }
    } else if (rows.length === 0) {
      fail(
        `🗄️  ❌ Table '${tableToCheck.tableName}': row with filter '${JSON.stringify(rowCheck.queryFilter)}' not found`,
      );
      return false;
    }

    // For each row that is returned, if rows are returned, check the column values match the assertions.
    if (rowCheck?.columnChecks !== undefined) {
      for (const row of rows) {
        Object.entries(rowCheck.columnChecks).forEach(([columnName, assertion]) => {
          const message = `Table '${tableToCheck.tableName}': with filter '${JSON.stringify(
            rowCheck.queryFilter,
          )}': has column ${columnName} expecting '${assertion}'. Actual value: '${row[columnName]}'`;

          if (!checkAssertion(`DB.${tableToCheck.tableName}.${columnName}`, row[columnName], assertion, false)) {
            fail(`🗄️  ❌ ${message}`);
            allRowsPassed = false;
          } else {
            console.info(`🗄️  ✅ ${message}`);
          }
        });
      }
    }
  }
  return allRowsPassed;
};

// Go through the tables and check that the row count changed by the expected amount
export const checkTableRowCountDelta = async (
  tableToCheck: TableToCheck,
  tableCountBefore: number,
  dbService: DatabaseServiceInterface,
  printLog = true,
): Promise<boolean> => {
  const table = describeTable(tableToCheck);
  let currentCount: number;
  try {
    currentCount = await countRowsOf(tableToCheck, dbService, "after");
  } catch (e) {
    fail(`🗄️  ❌ ${errorMessage(e)}`);
    return false;
  }
  const actualDelta = currentCount - tableCountBefore;

  // show the current count and table count before
  // Silent when used for checking all tables.
  if (printLog) console.info(`🗄️  ${table}: Before: ${tableCountBefore} After: ${currentCount}`);
  if (actualDelta !== tableToCheck.expectedRowCountChange) {
    fail(
      `🗄️  ❌ ${table}: row count did not change by ${tableToCheck.expectedRowCountChange} as expected. Actual change: ${actualDelta}`,
    );
    return false;
  }
  if (printLog) console.info(`🗄️  ✅ ${table}: row count changed by ${actualDelta} as expected.`);

  return true;
};

// Assertion parsing and evaluation live in assertions.mts; these wrappers keep the existing API.
export { parseValue };

export const validateAssertion = (path: string, assertion: string): void => {
  parseAssertion(path, assertion);
};

// Asserts that the value at the path corresponds to the assertion (see assertions.mts for the syntax).
export const checkAssertion = (
  path: string,
  value: unknown,
  assertion: string,
  printErrorMessage: boolean,
): boolean => {
  const result = evaluateAssertion(path, value, parseAssertion(path, assertion));
  if (!result.pass && printErrorMessage) {
    fail(result.message);
  }
  return result.pass;
};

export const getUTCTimeNowString = (): string => {
  const now = new Date();
  return now.toISOString().substring(0, 19) + "Z";
};

// Expected status codes: a number, or a list of codes, "NNN-NNN" ranges and "Nxx" classes, e.g. [201, "300-399", "5xx"].
export const checkStatusCode = (statusCode: number, expectedStatusCode: number | (string | number)[]): boolean => {
  if (typeof expectedStatusCode === "number") {
    return statusCode === expectedStatusCode;
  }
  return expectedStatusCode.some((expected) => {
    // "5xx" is the range 500-599.
    const statusClass = String(expected).match(/^([1-5])xx$/i);
    if (statusClass) {
      return Math.floor(statusCode / 100) === Number(statusClass[1]);
    }
    const [from, to = from] = String(expected).split("-");
    return statusCode >= parseInt(from) && statusCode <= parseInt(to);
  });
};
