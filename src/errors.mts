// Exit codes: 0 every test unit passed, 1 a test unit failed, 2 Witcher could not run the tests.
export const EXIT_PASSED = 0;
export const EXIT_TESTS_FAILED = 1;
export const EXIT_SETUP_ERROR = 2;

// Witcher could not run the tests (configuration, database, CLI usage or report problems): exit code 2.
export class WitcherSetupError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "WitcherSetupError";
  }
}
