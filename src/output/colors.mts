export type ColorStyle = "highlight" | "success" | "failure";

const CODES: Record<ColorStyle, string> = {
  highlight: "\x1b[36;1m",
  success: "\x1b[32m",
  failure: "\x1b[31m",
};
const RESET = "\x1b[0m";

// Colour is off when NO_COLOR is set to any non-empty value (https://no-color.org) or stdout is not a TTY.
export function detectColorSupport(env: Record<string, string | undefined>, stdoutIsTTY: boolean | undefined): boolean {
  if (env.NO_COLOR) {
    return false;
  }
  return stdoutIsTTY === true;
}

let colorEnabled = detectColorSupport(process.env, process.stdout.isTTY);

export function setColorEnabled(enabled: boolean): void {
  colorEnabled = enabled;
}

export function isColorEnabled(): boolean {
  return colorEnabled;
}

export function colorize(text: string, style: ColorStyle): string {
  return colorEnabled ? `${CODES[style]}${text}${RESET}` : text;
}

// eslint-disable-next-line no-control-regex
const ANSI_CODES = /\x1b\[[0-9;]*m/g;

// Removes colour codes anywhere in the text (for report files and recorded failures).
export function stripAnsi(text: string): string {
  return text.replace(ANSI_CODES, "");
}
