import { errorMessage } from "../errors.mjs";
import { fail } from "../output/testOutput.mjs";
import axios, { AxiosError } from "axios"; // Newer node has fetch built in, node-fetch has known issue with hanging with larger responses. Using axios for now.
import { AxiosResponse, AxiosRequestConfig, RawAxiosRequestHeaders } from "axios";
import {
  DebugResponseOptions,
  EndpointDetails,
  PathToVariableMap,
  ResponseVariable,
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
  countRowsBefore,
  CountsBefore,
  setTestRunVariableFromDb,
} from "../helpers.mjs";

export const DEFAULT_REQUEST_TIMEOUT_MS = 30000;

export type PredefinedVariables = { [key: string]: unknown };

// Predefined variables are fixed for the whole test unit.
export const createPredefinedVariables = (): PredefinedVariables => ({
  "random.hash": randomHash(),
  "dateTime.now": getUTCTimeNowString(),
  "random.number": Math.floor(Math.random() * 10000),
});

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
    let countsBefore: CountsBefore = { listed: [], others: [] };
    let apiResponse: AxiosResponse;

    console.info(`\n\n💊💊💊💊💊 RUNNING TEST: ${testConfigRaw.name} 💊💊💊💊💊`);

    // Do the variable replacement. variablesToSet entries are replaced later, one at a time just before each runs,
    // so an entry can use a variable that an earlier entry set. random.* and dateTime.now are the same throughout.
    const predefined = createPredefinedVariables();
    const { variablesToSet, ...testConfigWithoutVariablesToSet } = testConfigRaw;
    const testConfig = TestRunnerService.replaceVariables(
      testConfigWithoutVariablesToSet,
      this.testRunVariables,
      predefined,
    );
    const prepareVariableToSet = (entry: PathToVariableMap) =>
      TestRunnerService.replaceVariables(entry, this.testRunVariables, predefined);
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
      // Each listed table with expectedRowCountChange is counted with its own countFilter; with
      // tablesHaveNoUnexpectedRowCountChanges, every table is also counted whole.
      countsBefore = await countRowsBefore(testConfig.validation, this.dbService);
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
          fail(`🔗❌ ${errorMessage(error)}`);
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

    // Values captured as sensitive must not appear in this response's diagnostics either, whatever the status.
    // The entries are resolved in order on a scratch copy of the variables, so a sensitive path can use a variable
    // that an earlier response entry sets; nothing is committed here. A database entry is not run here, and an entry
    // can fail, so after either the scratch values may be stale: every later sensitive entry then counts as not found.
    // If a sensitive value is not found before the diagnostics, neither the body nor the headers are printed.
    const scratch: { [key: string]: unknown } = { ...this.testRunVariables };
    let scratchMayBeStale = false;
    let sensitiveUnresolved = false;
    for (const variableToSet of variablesToSet ?? []) {
      if (variableToSet.source === "db" || (scratchMayBeStale && variableToSet.sensitive)) {
        scratchMayBeStale = true;
        if (variableToSet.sensitive) sensitiveUnresolved = true;
        continue;
      }
      try {
        const entry = TestRunnerService.replaceVariables(variableToSet, scratch as TestRunVariables, predefined);
        // Reserved: the capture itself does not set it either.
        if (entry.variableName === "testRunHash") continue;
        const value = FetchUtils.getValueFromResponseAndPath(apiResponse, (entry as ResponseVariable).path, false);
        scratch[entry.variableName] = value;
        if (entry.sensitive) registerSecret(value);
      } catch {
        scratchMayBeStale = true;
        if (variableToSet.sensitive) sensitiveUnresolved = true;
      }
    }
    const debugResponseOptions = this.testRunnerOptions.debugResponseOptions;
    if (sensitiveUnresolved && (debugResponseOptions.showBody || debugResponseOptions.showHeaders)) {
      console.log(
        `🔍  ${testConfig.name} Body and headers hidden: a sensitive variable is set from the response, and its value ` +
          "cannot be found yet.",
      );
    }

    // General logging and diagnostics
    // TODO: can make this more sophisticated and log the runs to file.
    await responseLoggingAndDiagnostics(
      this.testRunVariables.testRunHash,
      testConfig.name,
      apiResponse,
      sensitiveUnresolved ? { ...debugResponseOptions, showBody: false, showHeaders: false } : debugResponseOptions,
    );

    // Validation after the response has come back

    // Check if the statusCode is 200 or the statusCode specified in the testConfig object.
    const expectedStatusCode = testConfig?.validation?.statusCode || 200;
    let capturesCompleted = false;
    if (checkStatusCode(apiResponse.status, expectedStatusCode)) {
      console.info(
        `✅ Status Code Check Success! (Got ${colorize(String(apiResponse.status), "highlight")}` +
          ` as expected${testConfig.validation?.statusCode ? "" : " default"}.)`,
      );
      if (variablesToSet) {
        try {
          // In order: an entry can use the variables that earlier entries set.
          for (const variableToSet of variablesToSet) {
            const entry = prepareVariableToSet(variableToSet);
            if (entry.source === "db") {
              await setTestRunVariableFromDb(this.testRunVariables, entry, this.dbService);
            } else {
              setTestRunVariablesFromResponse(this.testRunVariables, [entry], apiResponse);
            }
          }
          capturesCompleted = true;
        } catch (e) {
          fail(`❌❌❌ Error: ${testConfig.name} - Variable Setting Failed! ${errorMessage(e)}`, "info");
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
        if (!(await checkTables(testConfig.validation.tablesToCheck, countsBefore, this.dbService))) {
          success = false;
        }
      }
    }

    // A sensitive value that the early pass could not find, and that the captures did not set (the status check or
    // a capture failed), was never registered as a secret: assertion messages must not print response values then.
    const hideValues = sensitiveUnresolved && !capturesCompleted;
    const valuesHiddenNote = "(values hidden: a sensitive variable is set from this response, and was not set)";

    if (testConfig.validation?.assertions) {
      // iterate over the assertions array
      for (const assertion of testConfig.validation.assertions) {
        // An error in one assertion fails it, and the remaining assertions still run.
        try {
          const actualValue = await FetchUtils.getValueFromResponseAndPath(apiResponse, assertion.path, false);
          if (checkAssertion(assertion.path, actualValue, assertion.assertion, !hideValues)) {
            console.info(`🛂 ✅ Assertion Success! ${assertion.assertion} for ${assertion.path}.`);
          } else {
            if (hideValues) {
              fail(`🛂 ❌ Assertion Failed for "${assertion.path}": ${assertion.assertion} ${valuesHiddenNote}`);
            }
            success = false;
          }
        } catch (e) {
          fail(`🛂 ❌ Assertion Failed for "${assertion.path}": ${hideValues ? valuesHiddenNote : errorMessage(e)}`);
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
  public static replaceVariables<T>(
    testConfigRaw: T,
    variables: { [key: string]: string },
    // The values of random.hash, random.number and dateTime.now. New ones unless given.
    predefined: PredefinedVariables = createPredefinedVariables(),
  ): T {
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

    return walk(testConfigRaw) as T;
  }
}
