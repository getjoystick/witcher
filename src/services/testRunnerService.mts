import { fail } from "../output/testOutput.mjs";
import axios, { AxiosError } from "axios"; // Newer node has fetch built in, node-fetch has known issue with hanging with larger responses. Using axios for now.
import { AxiosResponse, AxiosRequestConfig, RawAxiosRequestHeaders } from "axios";
import {
  DebugResponseOptions,
  EndpointDetails,
  TestConfig,
  TestRunnerOptions,
  TestRunVariables,
} from "../models/models.mjs";
import DatabaseServiceInterface from "./db/databaseServiceInterface.mjs";
import { EnvValueType, isEnvReference, readEnvVariable } from "./envVariables.mjs";
import { registerSecret } from "../redaction.mjs";
import { colorize } from "../output/colors.mjs";
import {
  responseLoggingAndDiagnostics,
  setTestRunVariablesFromResponse,
  FetchUtils,
  randomHash,
  checkAssertion,
  variableRegex,
  typedVariableRegex,
  getUTCTimeNowString,
  checkStatusCode,
  checkTables,
} from "../helpers.mjs";

export const DEFAULT_REQUEST_TIMEOUT_MS = 30000;

// The request timeout for a test unit: its own timeoutMs, else the run's requestTimeoutMs, else 30 s.
export function requestTimeoutMs(endpointDetails: EndpointDetails, testRunnerOptions: TestRunnerOptions | undefined) {
  return endpointDetails.timeoutMs ?? testRunnerOptions?.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
}

export default class TestRunnerService {
  // create a testRunHash string variable to use later
  public testRunVariables: TestRunVariables;
  private dbService!: DatabaseServiceInterface;
  private testRunnerOptions: TestRunnerOptions & { debugResponseOptions: DebugResponseOptions } = {
    debugResponseOptions: {
      showBody: false,
      showHeaders: false,
      showStatusCode: false,
      showRequestErrors: false,
    },
  };

  // constructor to set the testRunHash
  constructor(
    dbService: DatabaseServiceInterface | undefined = undefined,
    initialTestRunVariables: TestRunVariables = {},
    testRunnerOptions: TestRunnerOptions | undefined = undefined,
  ) {
    // Set a unique testRunHash for this test run.
    this.testRunVariables = initialTestRunVariables;
    this.testRunVariables["testRunHash"] = randomHash();

    // TODO: refactor handling of optional dbService.
    if (typeof dbService !== "undefined") this.dbService = dbService;

    // TODO: refactor handling of test run options with optional assignment for individual options.
    if (typeof testRunnerOptions !== "undefined") {
      this.testRunnerOptions = {
        ...this.testRunnerOptions,
        ...testRunnerOptions,
        debugResponseOptions: {
          ...this.testRunnerOptions.debugResponseOptions,
          ...testRunnerOptions.debugResponseOptions,
        },
      };
    }
  }

  public async runTest(testConfigRaw: TestConfig): Promise<boolean> {
    let success = true;
    let tableCountsBefore: {
      tableName: string;
      schemaName?: string;
      count: number;
    }[] = [];
    let apiResponse: AxiosResponse;

    console.info(`\n\n💊💊💊💊💊 RUNNING TEST: ${testConfigRaw.name} 💊💊💊💊💊`);

    // Do the variable replacement.
    // TODO: handle error if the requested variable is not available in testRunVariables.
    const testConfig: TestConfig = TestRunnerService.replaceVariables(testConfigRaw, this.testRunVariables);
    if (testConfig?.description) console.info(`${testConfig.description}`);
    console.info(`🔗🔗🔗🔗🔗 ${testConfig.endpointDetails.method.toUpperCase()} ${testConfig.endpointDetails.url}`);

    if (testConfig.waitForMs) {
      console.info(`⏳⏳⏳⏳⏳ Waiting for ${testConfig.waitForMs}ms`);
      await new Promise((resolve) => setTimeout(resolve, testConfig.waitForMs));
    }

    if (
      typeof this.dbService !== "undefined" &&
      (testConfig.validation?.tablesToCheck || testConfig.validation?.tablesHaveNoUnexpectedRowCountChanges)
    ) {
      // Check if the tablesToCheck array exists on the testConfig object. If so, check do the table check.
      if (testConfig.validation?.tablesHaveNoUnexpectedRowCountChanges) {
        tableCountsBefore = await this.dbService.countRowsForAllTables();
      } else if (testConfig.validation?.tablesToCheck) {
        // for each item in the tablesToCheck array, iterate and check the length of the table then save it to an object with the table name as the key.
        await Promise.all(
          testConfig.validation.tablesToCheck.map(async (tableToCheck) => {
            if (tableToCheck.expectedRowCountChange !== undefined) {
              tableCountsBefore.push({
                tableName: tableToCheck.tableName,
                schemaName: tableToCheck.schemaName,
                count: await this.dbService.countRows(tableToCheck.tableName, tableToCheck.schemaName),
              });
            }
          }),
        );
      }
    } else if (
      typeof this.dbService === "undefined" &&
      (testConfig.validation?.tablesToCheck || testConfig.validation?.tablesHaveNoUnexpectedRowCountChanges)
    ) {
      console.info(`🗄️ 🟡  Table Validation SKIPPED. No database service available.`);
    }

    // Construct the API Request Config
    const timeoutMs = requestTimeoutMs(testConfig.endpointDetails, this.testRunnerOptions);
    const requestConfig: AxiosRequestConfig = {
      method: testConfig.endpointDetails.method,
      validateStatus: null,
      timeout: timeoutMs,
    };

    if (testConfig?.endpointDetails?.headers) {
      // The schema allows any JSON value; axios sends them as they always were.
      requestConfig.headers = testConfig.endpointDetails.headers as RawAxiosRequestHeaders;
    }

    if (testConfig?.endpointDetails?.body) {
      requestConfig.data = testConfig.endpointDetails.body;
    }

    // Make the request to the API
    try {
      apiResponse = await axios(testConfig.endpointDetails.url, requestConfig);
    } catch (error) {
      if (axios.isAxiosError(error) && (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT")) {
        fail(`🔗❌ Error: Request timed out after ${timeoutMs} ms.`);
        return false;
      }

      if (this.testRunnerOptions.debugResponseOptions?.showRequestErrors) {
        // Only a summary: the raw error holds the whole request config, including its headers.
        fail("🔗❌ Error: Test skipped! An error occurred while attempting the API call.");
        if (axios.isAxiosError(error)) {
          fail(`🔗❌ ${error.code ?? "ERROR"} - ${error.message}`);
          fail(`🔗❌ ${requestConfig.method?.toUpperCase()} ${testConfig.endpointDetails.url}`);
          if (error.response) {
            fail(`🔗❌ Response status: ${error.response.status}`);
          }
        } else {
          fail(`🔗❌ ${error instanceof Error ? error.message : String(error)}`);
        }
        return false;
      }

      if (axios.isAxiosError(error)) {
        const axiosError = error as AxiosError;
        fail(
          "🔗❌ Error: Test skipped! An error occurred while attempting the API call. Set debugResponseOptions.showRequestError to see details.",
        );
        fail(`🔗❌ ${axiosError.code} - ${axiosError.message}`);
        return false;
      }

      fail(
        "🔗❌ Error: Test skipped! An error occurred while attempting the API call. Set debugResponseOptions.showRequestError to see details.",
      );
      return false;
    }

    // Values captured as sensitive must not appear in this response's diagnostics either.
    for (const variableToSet of testConfig.variablesToSet ?? []) {
      if (variableToSet.sensitive) {
        registerSecret(FetchUtils.getValueFromResponseAndPath(apiResponse, variableToSet.path, false));
      }
    }

    // General logging and diagnostics
    // TODO: can make this more sophisticated and log the runs to file.
    await responseLoggingAndDiagnostics(
      this.testRunVariables.testRunHash,
      testConfig.name,
      apiResponse,
      this.testRunnerOptions.debugResponseOptions,
    );

    // Validation after the response has come back

    // Check if the statusCode is 200 or the statusCode specified in the testConfig object.
    const expectedStatusCode = testConfig?.validation?.statusCode || 200;
    if (checkStatusCode(apiResponse.status, expectedStatusCode)) {
      console.info(
        `✅ Status Code Check Success! (Got ${colorize(String(apiResponse.status), "highlight")}` +
          ` as expected${testConfig.validation?.statusCode ? "" : " default"}.)`,
      );
      if (testConfig.variablesToSet) {
        try {
          await setTestRunVariablesFromResponse(this.testRunVariables, testConfig.variablesToSet, apiResponse);
        } catch (e) {
          fail(
            `❌❌❌ Error: ${testConfig.name} - Variable Setting Failed! ${e instanceof Error ? e.message : String(e)}`,
            "info",
          );
          success = false;
        }
      }
    } else {
      fail(
        `❌❌❌ Error: ${testConfig.name} - Status Code Check Failed! (Expected: ${expectedStatusCode} | Got: ${apiResponse.status})`,
        "info",
      );
      success = false;
    }

    if (typeof this.dbService !== "undefined") {
      if (testConfig.validation?.tablesToCheck || testConfig.validation?.tablesHaveNoUnexpectedRowCountChanges) {
        // use checkTableRowCountDeltas to check the tablesToCheck array against the tableCountsBefore object.
        if (!(await checkTables(testConfig.validation.tablesToCheck, tableCountsBefore, this.dbService))) {
          success = false;
        }
      }
    }

    if (testConfig.validation?.assertions) {
      // iterate over the assertions array
      for (const assertion of testConfig.validation.assertions) {
        // An error in one assertion fails it, and the remaining assertions still run.
        try {
          const actualValue = await FetchUtils.getValueFromResponseAndPath(apiResponse, assertion.path, false);
          if (checkAssertion(assertion.path, actualValue, assertion.assertion, true)) {
            console.info(`🛂 ✅ Assertion Success! ${assertion.assertion} for ${assertion.path}.`);
          } else {
            success = false;
          }
        } catch (e) {
          fail(`🛂 ❌ Assertion Failed for "${assertion.path}": ${e instanceof Error ? e.message : e}`);
          success = false;
        }
      }
    }

    return success;
  }

  public static getPredefinedVariables(): string[] {
    return ["random.number", "random.hash", "dateTime.now", "testRunHash"];
  }

  /**
   * Replaces variables in a string with their corresponding values from a variables object.
   * Variables are denoted in the input string using ${variableName} syntax.
   * Throws an error if a variable key is not found in the variables object.
   * @param testConfigRaw - the input string with variables to replace
   * @param variables - an object with variable key:value pairs
   * @returns JSON parsed string with variables replaced
   */
  public static replaceVariables(testConfigRaw: TestConfig, variables: { [key: string]: string }): TestConfig {
    // Predefined variables are fixed for the whole test unit.
    const predefined: { [key: string]: unknown } = {
      "random.hash": randomHash(),
      "dateTime.now": getUTCTimeNowString(),
      "random.number": Math.floor(Math.random() * 10000),
    };

    const lookup = (variableKey: string): unknown => {
      if (isEnvReference(variableKey)) {
        return readEnvVariable(variableKey);
      }
      if (variableKey in predefined) {
        return predefined[variableKey];
      }
      const variableValue = (variables as { [key: string]: unknown })[variableKey];
      if (variableValue === undefined) {
        throw new Error(`Variable "${variableKey}" not found.`);
      }
      return variableValue;
    };

    // Untyped "${ x }" is replaced as text anywhere in a string.
    const substituteText = (text: string): string =>
      text.replace(variableRegex, (match: string, variableKey: string) => String(lookup(variableKey)));

    // A string that is exactly "${ x : number }" or "${ x : boolean }" becomes the raw number or boolean.
    const substituteValue = (text: string): unknown => {
      const typed = text.match(typedVariableRegex);
      if (typed && isEnvReference(typed[1])) {
        return readEnvVariable(typed[1], process.env, typed[2] as EnvValueType);
      }
      if (typed) {
        const variableValue = lookup(typed[1]);
        if (typeof variableValue === "number" || typeof variableValue === "boolean") {
          return variableValue;
        }
        throw new Error(`Variable "${typed[1]}" is not correct type.`);
      }
      return substituteText(text);
    };

    // Substitute inside the parsed config (string values and object keys), so a value can never change the
    // structure of the config: quotes, backslashes and newlines in values are kept as data.
    const walk = (node: unknown): unknown => {
      if (typeof node === "string") {
        return substituteValue(node);
      }
      if (Array.isArray(node)) {
        return node.map(walk);
      }
      if (node !== null && typeof node === "object") {
        return Object.fromEntries(Object.entries(node).map(([key, value]) => [substituteText(key), walk(value)]));
      }
      return node;
    };

    return walk(testConfigRaw) as TestConfig;
  }
}
