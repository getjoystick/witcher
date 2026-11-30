// Failure output for test units. fail() prints a failure exactly as before and, while a test unit is being recorded,
// keeps a plain-text copy for the run report (JUnit/JSON).

let recorded: string[] | undefined;

// Leading emoji, ❌ marks, spaces and dashes; colour codes anywhere.
const LEADING_PREFIX = /^(?:\p{Extended_Pictographic}|\u{FE0F}|\u{200D}|[\s-])+/u;
// eslint-disable-next-line no-control-regex
const ANSI_CODES = /\x1b\[[0-9;]*m/g;

export function stripEmojiPrefix(message: string): string {
  return message.replace(ANSI_CODES, "").replace(LEADING_PREFIX, "");
}

export function fail(message: string, stream: "error" | "info" = "error"): void {
  if (stream === "info") {
    console.info(message);
  } else {
    console.error(message);
  }
  recorded?.push(stripEmojiPrefix(message));
}

export function startRecording(): void {
  recorded = [];
}

export function stopRecording(): string[] {
  const failures = recorded ?? [];
  recorded = undefined;
  return failures;
}
