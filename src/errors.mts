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

// The text to show for any thrown value. A config validation error (which carries an `errors` list, such as
// InvalidSetupConfigError) also says what is wrong, e.g. the unknown key.
export function errorMessage(e: unknown): string {
  if (!(e instanceof Error)) {
    return String(e);
  }
  const details = (e as { errors?: unknown }).errors;
  if (Array.isArray(details) && details.length > 0) {
    return `${e.message.replace(/\.$/, "")}: ${details.map((detail) => String(detail).trim()).join("; ")}`;
  }
  return e.message;
}
