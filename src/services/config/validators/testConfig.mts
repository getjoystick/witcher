import { InvalidSetupConfigError } from "./setupConfig.mjs";
import { formatValidationError } from "./shared.mjs";
import Ajv from "ajv";
import { TestUnitsConfigSchema } from "./schemas.mjs";
import { Assertion, TableToCheck, TestConfig, TestUnitsConfigRaw } from "../../../models/models.mjs";
import { validateAssertion, variableRegexFullSyntax } from "../../../helpers.mjs";
import TestRunnerService from "../../testRunnerService.mjs";
import { EnvValueType, isEnvReference, readEnvVariable } from "../../envVariables.mjs";

// allowUnionTypes: a filter condition is one schema with type ["string", "number", "boolean", "null", "object"].
export const testUnitsConfigValidator = new Ajv({ allowUnionTypes: true }).compile(TestUnitsConfigSchema);

// TODO: Support multiple endpoints and databases, and a way in the TestConfig to specify which one to use.
export const validateConfigsAndExtractTestSet = (
  testsUnitsConfigs: TestUnitsConfigRaw[],
  initialVariables: string[],
): TestConfig[] => {
  let tests: TestConfig[] = [];
  for (let i = 0; i < testsUnitsConfigs.length; i++) {
    // Validate the test unit matches the expected schema.
    if (!testUnitsConfigValidator(testsUnitsConfigs[i])) {
      console.error(`    🛑 Test Units validation failed at index ${i}:`);
      testUnitsConfigValidator.errors?.forEach((error) => {
        console.error(`    ${formatValidationError(error)}`);
      });
      throw new InvalidSetupConfigError(
        `Test config validation failed.`,
        testUnitsConfigValidator.errors?.map(formatValidationError) ?? [],
      );
    }

    tests = tests.concat(testsUnitsConfigs[i].testUnits);
  }

  // Let's check that in the tests, we are using variables only after they have been defined.
  const definedVariables = new Set<string>(initialVariables.concat(TestRunnerService.getPredefinedVariables()));

  for (let i = 0; i < tests.length; i++) {
    let test = tests[i];
    let testAsJson = JSON.stringify(test);
    // The test unit is checked first, without variablesToSet: its variables are replaced when it starts. Then each
    // variablesToSet entry, in order: it is replaced just before it runs, so it can use what earlier entries set.
    const { variablesToSet, ...testWithoutVariablesToSet } = test;
    checkVariablesAreDefined(test.name, JSON.stringify(testWithoutVariablesToSet), definedVariables);
    for (const variableToSet of variablesToSet ?? []) {
      checkVariablesAreDefined(test.name, JSON.stringify(variableToSet), definedVariables);
      definedVariables.add(variableToSet.variableName);
    }
    testAsJson = testAsJson.replaceAll(variableRegexFullSyntax, "1");
    test = JSON.parse(testAsJson);

    // Validate the assertions are written correctly.
    if (test.validation?.tablesToCheck) {
      test.validation.tablesToCheck.forEach((tableToCheck: TableToCheck, idx: number) =>
        validateRawTableToCheck(idx, test.name, tableToCheck),
      );
    }
    if (test.validation?.assertions) {
      test.validation.assertions.forEach((assertion: Assertion, idx: number) =>
        validateRawAssertion(idx, test.name, assertion),
      );
    }
  }

  return tests;
};

// Throws if the text uses a variable that is not defined yet, or an environment variable that is not set.
const checkVariablesAreDefined = (testName: string, text: string, definedVariables: Set<string>): void => {
  for (const match of text.matchAll(variableRegexFullSyntax)) {
    // Environment variables are checked now, so a missing one fails the run before any request is sent.
    if (isEnvReference(match[1])) {
      try {
        readEnvVariable(match[1], process.env, match[3] as EnvValueType | undefined);
      } catch (e) {
        console.error(`    🛑 Test Units configuration validation failed.`);
        console.error(`       Test Unit "${testName}": ${(e as Error).message}`);
        throw e;
      }
      continue;
    }
    if (!definedVariables.has(match[1])) {
      console.error(`    🛑 Test Units configuration validation failed.`);
      console.error(
        `       Test Unit "${testName}" attempts to use variable "` +
          "${ " +
          `${match[1]}` +
          ` }" before it is set. Please set the variable before using it.`,
      );
      throw new Error(`Test Unit "${testName}" attempts to use variable "\${ ${match[1]} }" before it is set.`);
    }
  }
};

const validateRawAssertion = (idx: number, name: string, assertion: { path: string; assertion: string }): void => {
  try {
    validateAssertion(assertion.path, assertion.assertion);
  } catch (error) {
    if (error instanceof Error) {
      throw new Error(`Test config "${name}": ${error.message}`, { cause: error });
    }
    throw new Error(`Test config "${name}": ${error}`, { cause: error });
  }
};

const validateRawTableToCheck = (idx: number, name: string, tableToCheck: TableToCheck): void => {
  try {
    tableToCheck.rowChecks?.forEach((rowCheck, idx: number) => {
      for (const path in rowCheck.columnChecks) {
        validateAssertion(path, rowCheck.columnChecks[path]);
      }
      if (rowCheck.rowCountAssertion) {
        validateRawAssertion(idx, name, {
          path: `${tableToCheck.tableName} rows count`,
          assertion: rowCheck.rowCountAssertion,
        });
      }
    });
  } catch (error) {
    if (error instanceof Error) {
      throw new Error(`Test "${name}" has invalid db table assertion: ${error.message}`, { cause: error });
    }
    throw new Error(`Test "${name}" has invalid db table row assertion: ${error}`, { cause: error });
  }
};
