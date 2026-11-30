#!/usr/bin/env node

import { runInteractiveApp } from "./cli-interfaces/interactive/runner.mjs";
import { isPromptExit } from "./helpers.mjs";
import { runNonInteractiveApp } from "./cli-interfaces/non-interactive/runner.mjs";
import { PROJECT_EMOJIS } from "./services/const/formatting.mjs";
import { installConsoleRedaction } from "./redaction.mjs";
import { EXIT_SETUP_ERROR } from "./errors.mjs";

// Redact registered secrets (WITCHER_VAR_* values, the secrets file, sensitive variables) from all output.
installConsoleRedaction();

console.log(`\n${PROJECT_EMOJIS}  Welcome to Witcher API Test Runner!`);

if (process.argv.length > 2) {
  runNonInteractiveApp();
} else {
  runInteractiveApp().catch((e) => {
    if (isPromptExit(e)) {
      console.log("Thank you! See you soon!");
      process.exit(0);
    }
    console.error(e);
    process.exit(EXIT_SETUP_ERROR);
  });
}
