import { TestRunConfig, promptTestRunConfig } from "./chooseConfig.mjs";
import { select } from "@inquirer/prompts";
import { TestFlowControllerService } from "../../services/testFlowControllerService.mjs";
import { isPromptExit } from "../../helpers.mjs";
import { FailureChoice } from "../../models/options.mjs";

export async function runInteractiveApp() {
  let testRunConfig: TestRunConfig | undefined;

  do {
    let rerunPrevious = false;
    if (testRunConfig) {
      const exitSymbol = Symbol("exit");
      const rerunResponse = await select<boolean | typeof exitSymbol>({
        message: "Would you like to rerun the last test run?",
        choices: [
          {
            name: "Yes",
            value: true,
          },
          {
            name: "No",
            value: false,
          },
          {
            name: "Exit",
            value: exitSymbol,
          },
        ],
      });
      if (rerunResponse === exitSymbol) {
        console.log("Thank you! See you soon!");
        process.exit(0);
      }

      rerunPrevious = rerunResponse;
    }

    if (!testRunConfig || !rerunPrevious) {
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
      await testFlowControllerService.runTests();
    } catch (e) {
      // Ctrl+C inside a prompt during the run (e.g. "continue the test run?") must exit, not loop.
      if (isPromptExit(e)) {
        throw e;
      }
      // Otherwise intentionally blank.
      // Errors is already displayed by `runTests` – the next iteration will prompt the user to continue.
    }

    // eslint-disable-next-line no-constant-condition
  } while (true);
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
