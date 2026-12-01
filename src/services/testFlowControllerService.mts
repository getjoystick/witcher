import { fail } from "../output/testOutput.mjs";
import { FailureChoice, FailurePolicy, Option, Options, SecretConfigLoader } from "../models/options.mjs";
import { ConfigLoader } from "./config/loaderInterface.mjs";
import {
  DatabaseConnectionOptions,
  SetupConfigRaw,
  StandardizedDatabaseConnectionOptions,
  TestConfig,
  TestRunVariables,
} from "../models/models.mjs";
import { InvalidSetupConfigError } from "./config/validators/setupConfig.mjs";
import TestRunnerService from "./testRunnerService.mjs";
import { validateConfigsAndExtractTestSet } from "./../services/config/validators/testConfig.mjs";
import DatabaseServiceInterface from "./db/databaseServiceInterface.mjs";
import Postgres from "./db/postgres.mjs";
import Mysql from "./db/mysql.mjs";
import { PROJECT_EMOJIS } from "./const/formatting.mjs";
import fs from "node:fs";
import { isPromptExit } from "../helpers.mjs";
import { errorMessage, WitcherSetupError } from "../errors.mjs";
import { RunReport, TestOutcome } from "../reporting/report.mjs";
import { startRecording, stopRecording } from "../output/testOutput.mjs";

import { resolveEnvReferences } from "./envVariables.mjs";
import { registerSecret } from "../redaction.mjs";

// Milliseconds since a performance.now() timestamp, to the microsecond.
const elapsedMs = (started: number): number => Math.round((performance.now() - started) * 1000) / 1000;

export type RunOutcome = "passed" | "failed" | "error";

// What a rerun of only the failed test units needs from the last run: which test units failed, and the variables
// the run ended with (values captured by earlier test units, and the same testRunHash). The variables can hold
// secrets, so they are kept here, never in the RunReport.
export interface RerunState {
  failed: { name: string; suite: string }[];
  variables: TestRunVariables;
}

export interface TestExecutionResult {
  // "error": Witcher could not run the tests (exit code 2), as opposed to a test unit failing (exit code 1).
  outcome: RunOutcome;
  report: RunReport;
}

export class TestFlowControllerService {
  public constructor(
    private configLoader: ConfigLoader,
    private secretsLoader: SecretConfigLoader,
    private options: Options,
    private promptUserToContinue: () => Promise<boolean>,
    // Asked when a test unit fails and the policy is "ask". Without it, "ask" stops the run.
    private promptOnFailure?: (testName: string) => Promise<FailureChoice>,
  ) {}

  // Each test unit's result, in run order, for the report. Kept on the instance so a run that never finishes can
  // still report what it did (getPartialReport).
  private outcomes: TestOutcome[] = [];
  private startedAt = new Date();
  // The test unit running now and the ones not started yet, for a report of a run that never finishes.
  private inFlight: { name: string; suite: string; started: number } | undefined;
  private notStarted: { name: string; suite: string }[] = [];
  // The variables of the last run, and whether it failed (as opposed to passed, or could not run).
  private lastVariables: TestRunVariables | undefined;
  private lastOutcome: RunOutcome | undefined;

  // What a rerun of the failed test units of the last run needs, or undefined if the last run had no failed test
  // units (it passed, or it could not run).
  public getRerunState(): RerunState | undefined {
    if (this.lastOutcome !== "failed" || !this.lastVariables) {
      return undefined;
    }
    const failed = this.outcomes
      .filter((outcome) => outcome.status === "failed")
      .map(({ name, suite }) => ({ name, suite }));
    return { failed, variables: { ...this.lastVariables } };
  }

  private buildReport(success: boolean, error: string | null, unfinished: TestOutcome[] = []): RunReport {
    return {
      startedAt: this.startedAt,
      durationMs: Date.now() - this.startedAt.getTime(),
      success,
      error,
      tests: [...this.outcomes, ...unfinished],
    };
  }

  // The report so far, for a run that is ending before runTests() returns: the test unit in flight counts as
  // failed, the ones not started as skipped.
  public getPartialReport(error: string): RunReport {
    const inFlight: TestOutcome[] = this.inFlight
      ? [
          {
            name: this.inFlight.name,
            suite: this.inFlight.suite,
            status: "failed",
            durationMs: elapsedMs(this.inFlight.started),
            failures: [`Did not finish: ${error}`],
          },
        ]
      : [];
    const notStarted: TestOutcome[] = this.notStarted.map((test) => ({
      ...test,
      status: "skipped",
      durationMs: 0,
      failures: [],
    }));
    return this.buildReport(false, error, [...inFlight, ...notStarted]);
  }

  // With a rerun state, runs only the test units that failed in that run (see getRerunState).
  public async runTests(rerun?: RerunState): Promise<TestExecutionResult> {
    const startedAt = new Date();
    this.startedAt = startedAt;
    this.outcomes = [];
    this.inFlight = undefined;
    this.notStarted = [];
    this.lastVariables = undefined;
    this.lastOutcome = undefined;
    const finish = (outcome: RunOutcome, error: string | null = null): TestExecutionResult => {
      this.lastOutcome = outcome;
      return { outcome, report: this.buildReport(outcome === "passed", error) };
    };

    this.displayOptions();
    // Load the config file.
    let testSetupConfigParsed: SetupConfigRaw | undefined;
    try {
      testSetupConfigParsed = await this.configLoader.loadAndValidateRootConfig();
    } catch (e) {
      if (e instanceof InvalidSetupConfigError) {
        console.error(`    🛑 Setup config validation failed:`);
        e.errors?.forEach((error) => {
          console.error(error);
        });
      }

      console.error("\n🤕 Oh no! There was an error loading the test setup config");
      // Say why: a missing file, invalid JSON, a rejected Joystick API key or a network error.
      if (!(e instanceof InvalidSetupConfigError)) {
        console.error(`   ${errorMessage(e)}`);
      }

      return finish("error", errorMessage(e));
    }

    try {
      return finish((await this.runTestLogic(testSetupConfigParsed, rerun)) ? "passed" : "failed");
    } catch (error) {
      // Ctrl+C at a prompt during the run is not a test error; let the CLI exit quietly.
      if (isPromptExit(error)) {
        throw error;
      }
      // Errors inside a test unit fail that test unit (runOneTest), so anything reaching here stopped the whole
      // run: invalid test units configs, an unset environment variable, the database, and so on.
      console.log("\n🤕 Oh no! There was an error running the test: ");
      console.log(errorMessage(error));
      return finish("error", errorMessage(error));
    }
  }

  private displayOptions() {
    // Check for options.
    if (this.options[Option.Interactive]) {
      console.log("👀  Interactive mode enabled; will pause between each Test Unit.");
    }
    const onFailure = this.options[Option.OnFailure];
    if (onFailure === "stop") {
      console.log("👀  Stop on failure: the run stops at the first test unit that fails.");
    } else if (onFailure === "ask") {
      console.log("👀  When a test unit fails, Witcher asks if you want to continue.");
    }
  }

  private async standardizeDbOptions(
    databaseConnectionOptions: DatabaseConnectionOptions,
  ): Promise<StandardizedDatabaseConnectionOptions> {
    let result = { ...databaseConnectionOptions };
    if ("sslCertificatePath" in databaseConnectionOptions) {
      const sslCertificatePath = databaseConnectionOptions.sslCertificatePath;
      if (sslCertificatePath) {
        const sslCertificate = (await fs.promises.readFile(sslCertificatePath)).toString();
        result = {
          ...databaseConnectionOptions,
          sslCertificate,
        };
      }
    }
    return result;
  }

  private async runTestLogic(setupConfig: SetupConfigRaw, rerun?: RerunState): Promise<boolean> {
    const secrets = this.secretsLoader ? await this.secretsLoader() : {};
    // Everything in the secrets file is a secret: keep it out of the output.
    // Every value of initialTestRunVariables (nested too), and the database user, password and certificate.
    // Host, port and database name are not secrets, and redacting e.g. "localhost" would garble URLs.
    registerSecret(secrets.initialTestRunVariables);
    const dbOptionsFromSecrets = secrets.databaseConnectionOptions as
      { user?: string; password?: string; sslCertificate?: string } | undefined;
    registerSecret([dbOptionsFromSecrets?.user, dbOptionsFromSecrets?.password, dbOptionsFromSecrets?.sslCertificate]);
    const initialTestRunVariables =
      setupConfig.initialTestRunVariables || secrets.initialTestRunVariables
        ? // Secrets are merged key by key, and `${ env.WITCHER_VAR_* }` references are resolved here, once.
          resolveEnvReferences({ ...setupConfig.initialTestRunVariables, ...secrets.initialTestRunVariables })
        : undefined;
    const setupConfigEnrichedWithSecrets = {
      ...setupConfig,
      ...secrets,
      initialTestRunVariables,
    };

    console.log("Start Test Run..........................................................");

    // Setup the initial variables for the test run.
    const initialVariables: string[] = [];
    if (setupConfigEnrichedWithSecrets.initialTestRunVariables) {
      Object.keys(setupConfigEnrichedWithSecrets.initialTestRunVariables).forEach((variable) => {
        initialVariables.push(variable);
      });
    }

    const testUnitConfigsNoExtension = setupConfigEnrichedWithSecrets.testUnitsConfigs.map((config) =>
      config.replace(/\.json$/, ""),
    );

    const testUnitConfigs = await this.configLoader.loadTestUnitsConfigs(testUnitConfigsNoExtension);
    // The full set is validated, also for a rerun: a test unit may use variables that earlier test units set.
    let testSet = validateConfigsAndExtractTestSet(testUnitConfigs, initialVariables);
    // The test units config each test unit came from, for reports (configs are flattened in order).
    let suites = testUnitConfigs.flatMap((config, i) => config.testUnits.map(() => testUnitConfigsNoExtension[i]));
    if (rerun) {
      ({ testSet, suites } = selectFailedTestUnits(testSet, suites, rerun));
    }

    // Check if setupConfig.databaseConnectionOptions is set, if so, connect to the database.
    let dbService: DatabaseServiceInterface | undefined = undefined;

    const dbOptions = setupConfigEnrichedWithSecrets?.databaseConnectionOptions;

    if (dbOptions) {
      const standardizedDbOptions = await this.standardizeDbOptions(dbOptions);
      if (standardizedDbOptions.dbms === "postgresql") {
        dbService = new Postgres();
      } else if (standardizedDbOptions.dbms === "mysql") {
        dbService = new Mysql();
      } else {
        throw new WitcherSetupError(`Database "${standardizedDbOptions.dbms}" is not supported.`);
      }
      await dbService.connect(standardizedDbOptions);
    }

    try {
      return await this.runTestSet(testSet, suites, dbService, setupConfigEnrichedWithSecrets, rerun?.variables);
    } finally {
      // Close DB connections so the process can exit as soon as the run ends (also after a failure).
      await dbService?.disconnect();
    }
  }

  private async runTestSet(
    testSet: Awaited<ReturnType<typeof validateConfigsAndExtractTestSet>>,
    suites: string[],
    dbService: DatabaseServiceInterface | undefined,
    setupConfigEnrichedWithSecrets: SetupConfigRaw,
    // For a rerun: the variables the last run ended with.
    carriedVariables?: TestRunVariables,
  ): Promise<boolean> {
    // The schema allows any JSON value; non-string values are used as they always were.
    const initialTestRunVariables = setupConfigEnrichedWithSecrets?.initialTestRunVariables as
      TestRunVariables | undefined;
    // Initialize a Test Runner with dbService and initialTestRunVariables
    const myTestRunner = new TestRunnerService(
      dbService,
      carriedVariables ? { ...initialTestRunVariables, ...carriedVariables } : initialTestRunVariables,
      setupConfigEnrichedWithSecrets?.testRunnerOptions,
    );
    if (carriedVariables?.testRunHash !== undefined) {
      // The same hash as the last run, so values built from it (content IDs, names) match what that run created.
      myTestRunner.testRunVariables.testRunHash = carriedVariables.testRunHash;
    }
    this.lastVariables = myTestRunner.testRunVariables;

    const successfulTests: string[] = [];
    const failedTests: string[] = [];
    let skippedTests: string[] = [];

    // Run the tests
    const remainingTests = (index: number) => {
      this.notStarted = []; // recorded as skipped outcomes below
      const remaining = testSet.slice(index + 1);
      remaining.forEach((test, offset) =>
        this.outcomes.push({
          name: test.name,
          suite: suites[index + 1 + offset],
          status: "skipped",
          durationMs: 0,
          failures: [],
        }),
      );
      return remaining.map((test) => test.name);
    };

    // "continue-all" turns asking off for the rest of this run.
    let onFailure = this.options[Option.OnFailure];

    for (const [index, testConfig] of testSet.entries()) {
      const started = performance.now();
      this.inFlight = { name: testConfig.name, suite: suites[index], started };
      this.notStarted = testSet.slice(index + 1).map((test, offset) => ({
        name: test.name,
        suite: suites[index + 1 + offset],
      }));
      startRecording();
      let passed: boolean;
      try {
        passed = await this.runOneTest(myTestRunner, testConfig);
      } finally {
        this.inFlight = undefined;
        const failures = stopRecording();
        // Recorded even when a prompt exit ends the run mid-test, so a partial report is accurate.
        this.outcomes.push({
          name: testConfig.name,
          suite: suites[index],
          status: "failed",
          durationMs: elapsedMs(started),
          failures,
        });
      }
      this.outcomes[this.outcomes.length - 1].status = passed ? "passed" : "failed";
      let askedAboutFailure = false;
      if (passed) {
        successfulTests.push(testConfig.name);
      } else {
        failedTests.push(testConfig.name);
        askedAboutFailure = onFailure === "ask" && this.promptOnFailure !== undefined;
        const choice = await this.decideAfterFailure(onFailure, testConfig.name);
        if (choice === "continue-all") {
          onFailure = "continue";
        }
        if (choice === "stop") {
          console.log(`\n`);
          console.log(`    ------------------------------------`);
          console.log(`    🛑 Ending Test Run: Test "${testConfig.name}" failed.`);
          // Still print the report, listing the tests that did not run.
          skippedTests = remainingTests(index);
          break;
        }
      }
      // After a failure the user has just answered a prompt, so do not also pause for this test unit.
      if (this.options[Option.Interactive] && !askedAboutFailure && !(await this.promptUserToContinue())) {
        // user wants to stop the run
        skippedTests = remainingTests(index);
        break;
      }
    }

    const status = {
      dbAvailable: !!dbService,
    };

    const failedWithDetails = this.outcomes.filter((outcome) => outcome.status === "failed");
    this.printReport(successfulTests, failedWithDetails, skippedTests, status);
    console.log("\n   📋  Test Run Finished  📋");

    return failedTests.length == 0;
  }

  // What to do after a failed test unit, from the failure policy (asking the user if the policy is "ask").
  private async decideAfterFailure(onFailure: FailurePolicy, testName: string): Promise<FailureChoice> {
    if (onFailure === "continue") {
      return "skip";
    }
    if (onFailure === "stop" || !this.promptOnFailure) {
      return "stop";
    }
    return this.promptOnFailure(testName);
  }

  // Runs one test unit. An error inside it (e.g. a variable that a failed earlier test should have set) fails
  // that test unit instead of aborting the whole run.
  private async runOneTest(testRunner: TestRunnerService, testConfig: TestConfig): Promise<boolean> {
    try {
      return await testRunner.runTest(testConfig);
    } catch (e) {
      if (isPromptExit(e)) {
        throw e;
      }
      fail(`❌❌❌ Error: ${testConfig.name} - ${errorMessage(e)}`);
      return false;
    }
  }

  // Print a report of the test run.
  private printReport(
    successfulTests: string[],
    failedTests: Pick<TestOutcome, "name" | "failures">[],
    skippedTests: string[],
    status: { [key: string]: unknown } = {},
  ) {
    console.log(`\n\n   ${PROJECT_EMOJIS}  Test Report  ${PROJECT_EMOJIS}`);
    console.log("   ------------------------------------");
    console.log(`   📋  Total Tests.....${successfulTests.length + failedTests.length}`);
    console.log(`   ✅  Successful......${successfulTests.length}`);
    console.log(`   ❌  Failed..........${failedTests.length}`);
    if (skippedTests.length > 0) {
      console.log(`   🟡  Skipped.........${skippedTests.length}`);
    }
    console.log("   ------------------------------------");

    if (!status.dbAvailable) {
      console.log("   🟡  Database not setup for this test run.");
      console.log("   ------------------------------------");
    }

    if (failedTests.length == 0) {
      console.log("   🎉  All attempted tests passed!");
      console.log("   ------------------------------------");
    }

    if (skippedTests.length > 0) {
      console.log("   🟡  Skipped Tests:");
      for (const skippedTest of skippedTests) {
        console.log(`   - ${skippedTest}`);
      }
      console.log("   ------------------------------------");
    }

    if (failedTests.length > 0) {
      console.log("   ❌  Failed Tests:");
      // Each with the reasons it failed (the same lines as in the JUnit/JSON report), so a CI log shows every
      // failure in one place.
      for (const failedTest of failedTests) {
        console.log(`   - ${failedTest.name}`);
        for (const line of failedTest.failures.flatMap((failure) => failure.split("\n"))) {
          console.log(`       ${line}`);
        }
      }
      console.log("   ------------------------------------");
    }
  }
}

// The test units of a rerun: those that failed in the last run (by name and test units config), in run order. A
// failed test unit that is not in the configs now (renamed or removed) is reported and not run.
function selectFailedTestUnits(
  testSet: TestConfig[],
  suites: string[],
  rerun: RerunState,
): { testSet: TestConfig[]; suites: string[] } {
  const key = (name: string, suite: string) => JSON.stringify([name, suite]);
  const available = new Set(testSet.map((test, i) => key(test.name, suites[i])));
  for (const { name, suite } of rerun.failed) {
    if (!available.has(key(name, suite))) {
      console.log(`🟡  Test unit "${name}" (${suite}) is not in the configs any more. It is not rerun.`);
    }
  }
  const wanted = new Set(rerun.failed.map(({ name, suite }) => key(name, suite)));
  const selected = testSet.flatMap((test, i) => (wanted.has(key(test.name, suites[i])) ? [i] : []));
  if (selected.length === 0) {
    throw new WitcherSetupError("None of the failed test units are in the configs now. Nothing to rerun.");
  }
  const count = selected.length;
  console.log(
    `🔁  Rerunning ${count} failed test unit${count === 1 ? "" : "s"} from the last run, ` +
      "with the variables that run ended with.",
  );
  return { testSet: selected.map((i) => testSet[i]), suites: selected.map((i) => suites[i]) };
}
