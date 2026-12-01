import { TestRunConfig, promptTestRunConfig } from "./chooseConfig.mjs";
import { select } from "@inquirer/prompts";
import { RerunState, TestFlowControllerService } from "../../services/testFlowControllerService.mjs";
import { isPromptExit } from "../../helpers.mjs";
import { FailureChoice } from "../../models/options.mjs";

type RerunChoice = "all" | "failed" | "new" | "exit";

export async function runInteractiveApp() {
  let testRunConfig: TestRunConfig | undefined;
  // The failed test units of the last run and its variables, to rerun only those.
  let rerunState: RerunState | undefined;

  do {
    let rerun: RerunState | undefined;
    if (testRunConfig) {
      const choice = await promptRerun(rerunState);
      if (choice === "exit") {
        console.log("Thank you! See you soon!");
        process.exit(0);
      }
      if (choice === "new") {
        testRunConfig = undefined;
      }
      rerun = choice === "failed" ? rerunState : undefined;
    }

    if (!testRunConfig) {
      testRunConfig = await promptTestRunConfig();
    }

    const { loader, options, secretLoader } = testRunConfig;

    const testFlowControllerService = new TestFlowControllerService(
      loader,
      secretLoader,
      options,
      promptUserToContinue,
      promptOnFailure,
    );

    try {
      await testFlowControllerService.runTests(rerun);
    } catch (e) {
      // Ctrl+C inside a prompt during the run (e.g. "continue the test run?") must exit, not loop.
      if (isPromptExit(e)) {
        throw e;
      }
      // Otherwise intentionally blank.
      // Errors is already displayed by `runTests` – the next iteration will prompt the user to continue.
    }
    rerunState = testFlowControllerService.getRerunState();

    // eslint-disable-next-line no-constant-condition
  } while (true);
}

// Asks what to run next. After a run with failed test units, rerunning only those is the first choice.
async function promptRerun(rerunState: RerunState | undefined): Promise<RerunChoice> {
  const count = rerunState?.failed.length ?? 0;
  const failedChoice = {
    name: `Yes, only the ${count} failed test unit${count === 1 ? "" : "s"}`,
    value: "failed" as const,
    description:
      "Load the configs again and run only the test units that failed, with the variables the last run ended " +
      "with. The data that the last run changed is not reset.",
  };
  return select<RerunChoice>({
    message: "Would you like to rerun the last test run?",
    choices: [
      ...(count > 0 ? [failedChoice] : []),
      { name: count > 0 ? "Yes, all test units" : "Yes", value: "all" },
      { name: "No, choose another config", value: "new" },
      { name: "Exit", value: "exit" },
    ],
  });
}

// Asks what to do after a test unit fails. "Skip" is first, so Enter continues the run.
async function promptOnFailure(testName: string): Promise<FailureChoice> {
  return select<FailureChoice>({
    message: `Test unit "${testName}" failed. What next?`,
    choices: [
      {
        name: "Skip it and continue",
        value: "skip",
        description: "Run the next test units. Ask again at the next failure.",
      },
      {
        name: "Continue, and do not ask again",
        value: "continue-all",
        description: "Run all remaining test units without asking.",
      },
      { name: "Stop the run", value: "stop", description: "Show the report now." },
    ],
  });
}

// Prompts user to select whether to continue the test run or not.
async function promptUserToContinue(): Promise<boolean> {
  return select({
    message: "Do you want to continue the test run?",
    choices: [
      {
        name: "Yes",
        value: true,
        description: "Continue the test run.",
      },
      {
        name: "No",
        value: false,
        description: "End the test run.",
      },
    ],
  });
}
