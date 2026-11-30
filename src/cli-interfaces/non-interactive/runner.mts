import { LocalLoader } from "../../services/config/local/loader.mjs";
import yargs from "yargs";
import { hideBin } from "yargs/helpers";
import { Option } from "../../models/options.mjs";
import { RunOutcome, TestFlowControllerService } from "../../services/testFlowControllerService.mjs";
import { loadAndValidateSecret } from "../../services/config/secrets/loader.mjs";
import JoystickLoader from "../../services/config/joystick/loader.mjs";
import { resolveJoystickApiKey } from "../../services/config/joystick/apiKey.mjs";
import { getJoystickProfile } from "../../services/config/joystick/profileStorage.mjs";
import { ConfigLoader } from "../../services/config/loaderInterface.mjs";
import { EXIT_PASSED, EXIT_SETUP_ERROR, EXIT_TESTS_FAILED } from "../../errors.mjs";

let runInProgress = false;

async function runTests(configLoader: ConfigLoader, secretPath: string | undefined, continueOnFailure: boolean) {
  const options = {
    [Option.Interactive]: false,
    [Option.StopOnFailure]: !continueOnFailure,
  };
  const secretsLoader = secretPath !== void 0 ? () => loadAndValidateSecret(secretPath) : undefined;

  const testFlowControllerService = new TestFlowControllerService(configLoader, secretsLoader, options, () => {
    throw new Error("Attempt to prompt user in non-interactive mode");
  });

  runInProgress = true;
  let result;
  try {
    result = await testFlowControllerService.runTests();
  } finally {
    runInProgress = false;
  }

  process.exitCode = EXIT_CODES[result.outcome];
}

const EXIT_CODES: Record<RunOutcome, number> = {
  passed: EXIT_PASSED,
  failed: EXIT_TESTS_FAILED,
  error: EXIT_SETUP_ERROR,
};

export function runNonInteractiveApp() {
  // Default to "could not run the tests": only a completed run sets 0 or 1. If a request promise never
  // settles (e.g. axios >= 1.16.1 when an HTTPS proxy drops the tunnel), the event loop empties and
  // Node would otherwise exit 0 with no tests run.
  process.exitCode = EXIT_SETUP_ERROR;
  process.on("exit", () => {
    if (runInProgress) {
      console.error("\n🛑 Witcher exited before the test run finished: a request never completed or failed.");
    }
  });

  yargs(hideBin(process.argv))
    .option("continue-on-failure", {
      type: "boolean",
      default: false,
      description: "Run every test unit even after one fails (by default the run stops at the first failure)",
    })
    .command(
      "local <rootConfigPath>",
      "Use test configs stored on your computer.",
      (yargs) => {
        return yargs
          .option("secret", {
            alias: "s",
            type: "string",
            demandOption: false,
            description: "Path to the secrets file",
          })
          .positional("rootConfigPath", {
            type: "string",
            demandOption: true,
            description: "Path to the root config file",
          });
      },
      async (argv) => {
        await runTests(new LocalLoader(argv.rootConfigPath), argv.secret, argv.continueOnFailure);
      },
    )
    .command(
      "joystick",
      "Use Joystick-hosted test configs. Joystick is a fast and modern remote configuration & dynamic content platform. Learn more at getjoystick.com!",
      (yargs) => {
        return yargs
          .option("apiKey", {
            alias: "a",
            type: "string",
            demandOption: false,
            description:
              "Joystick API key. Prefer --profile or the WITCHER_API_KEY environment variable: a key on the command line is visible in shell history and process lists",
          })
          .option("profile", {
            alias: "p",
            type: "string",
            demandOption: false,
            description: "Name of a Joystick environment saved in interactive mode (~/.witcher/.joystick.json)",
          })
          .option("configId", {
            alias: "c",
            type: "string",
            demandOption: true,
            description: "Joystick config ID",
          })
          .option("secret", {
            alias: "s",
            type: "string",
            demandOption: false,
            description: "Path to the secrets file",
          });
      },
      async (argv) => {
        let apiKey: string;
        try {
          apiKey = resolveJoystickApiKey(argv, process.env, getJoystickProfile);
        } catch (e) {
          console.error(`Error: ${e instanceof Error ? e.message : e}`);
          return; // process.exitCode is still 2: Witcher could not run the tests
        }
        await runTests(new JoystickLoader(apiKey, argv.configId), argv.secret, argv.continueOnFailure);
      },
    )
    .fail(function (msg) {
      if (msg) {
        console.log("Error: ", msg);
      }

      // A usage error (unknown command or option, missing argument): Witcher could not run the tests.
      process.exit(EXIT_SETUP_ERROR);
    })
    .demandCommand(1)
    // Reject unknown commands and options, so a typo (e.g. in CI) fails instead of silently exiting 0.
    .strict()
    .help()
    .parse();
}
