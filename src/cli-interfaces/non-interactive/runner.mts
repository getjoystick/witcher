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
import { RunReport } from "../../reporting/report.mjs";
import { setColorEnabled } from "../../output/colors.mjs";
import { WITCHER_VERSION } from "../../version.mjs";
import {
  EXITED_EARLY_MESSAGE,
  ReportOptions,
  reportOnExit,
  resolveReportOptions,
  writeReport,
} from "./reportOptions.mjs";

let runInProgress = false;
// For the exit handler: the run in progress and where its report goes.
let activeRun: TestFlowControllerService | undefined;
let reportOptions: ReportOptions | undefined;

type RunArgs = {
  secret?: string;
  continueOnFailure: boolean;
  reporter?: string;
  output?: string;
  color: boolean;
};

const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

// Writes the report if one was asked for. Failing to write it is a setup error (exit code 2).
function writeRequestedReport(report: RunReport) {
  if (reportOptions === undefined) {
    return;
  }
  try {
    writeReport(report, reportOptions);
  } catch (e) {
    console.error(`Error: ${errorMessage(e)}`);
    process.exitCode = EXIT_SETUP_ERROR;
  }
}

async function runTests(makeConfigLoader: () => ConfigLoader, args: RunArgs) {
  // --no-color; otherwise colour follows NO_COLOR and whether stdout is a terminal.
  if (!args.color) {
    setColorEnabled(false);
  }
  try {
    reportOptions = resolveReportOptions(args);
  } catch (e) {
    console.error(`Error: ${errorMessage(e)}`);
    return; // process.exitCode is still 2: Witcher could not run the tests
  }

  const startedAt = new Date();
  let configLoader: ConfigLoader;
  try {
    configLoader = makeConfigLoader();
  } catch (e) {
    // E.g. no Joystick API key. The report records why nothing ran.
    console.error(`Error: ${errorMessage(e)}`);
    writeRequestedReport({ startedAt, durationMs: 0, success: false, error: errorMessage(e), tests: [] });
    return; // process.exitCode is still 2
  }

  const options = {
    [Option.Interactive]: false,
    [Option.StopOnFailure]: !args.continueOnFailure,
  };
  const secretPath = args.secret;
  const secretsLoader = secretPath !== void 0 ? () => loadAndValidateSecret(secretPath) : undefined;

  const testFlowControllerService = new TestFlowControllerService(configLoader, secretsLoader, options, () => {
    throw new Error("Attempt to prompt user in non-interactive mode");
  });
  activeRun = testFlowControllerService;

  runInProgress = true;
  let result;
  try {
    result = await testFlowControllerService.runTests();
  } finally {
    runInProgress = false;
  }

  process.exitCode = EXIT_CODES[result.outcome];
  writeRequestedReport(result.report);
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
      console.error(`\n🛑 ${EXITED_EARLY_MESSAGE}`);
      // Synchronous, so it works in an exit handler. Exit code stays 2.
      const run = activeRun;
      if (run) {
        reportOnExit(() => run.getPartialReport(EXITED_EARLY_MESSAGE), reportOptions);
      }
    }
  });

  yargs(hideBin(process.argv))
    .option("continue-on-failure", {
      type: "boolean",
      default: false,
      description: "Run every test unit even after one fails (by default the run stops at the first failure)",
    })
    .option("reporter", {
      type: "string",
      choices: ["junit", "json"],
      description: "Also write a report file in this format (requires --output)",
    })
    .option("output", {
      type: "string",
      description: "Path of the report file (requires --reporter); parent directories are created",
    })
    .option("color", {
      type: "boolean",
      default: true,
      description:
        "Colour the output. --no-color turns it off; it is also off when NO_COLOR is set or output is not a terminal",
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
        await runTests(() => new LocalLoader(argv.rootConfigPath), argv);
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
        await runTests(
          () => new JoystickLoader(resolveJoystickApiKey(argv, process.env, getJoystickProfile), argv.configId),
          argv,
        );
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
    // Witcher's own version: yargs would otherwise read the nearest package.json, the user's project.
    .version(WITCHER_VERSION)
    .help()
    .parse();
}
