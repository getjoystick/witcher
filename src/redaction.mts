import util from "node:util";

// Keeps secrets out of Witcher's output. Values registered here (from WITCHER_VAR_* variables, the secrets file
// and captured variables marked sensitive) are replaced with [redacted] in everything printed through the console,
// and in GitHub Actions they are also masked in the rest of the job log.

export const REDACTED = "[redacted]";
// Shorter values would redact ordinary text (and are not plausible secrets).
const MIN_SECRET_LENGTH = 4;

const secrets = new Set<string>();
// Longest first, so a secret that contains another is replaced whole.
let ordered: string[] = [];

export function registerSecret(value: unknown, env: Record<string, string | undefined> = process.env) {
  if (typeof value !== "string" && typeof value !== "number") {
    return;
  }
  const text = String(value);
  if (text.length < MIN_SECRET_LENGTH || secrets.has(text)) {
    return;
  }
  secrets.add(text);
  ordered = [...secrets].sort((a, b) => b.length - a.length);
  if (env.GITHUB_ACTIONS === "true") {
    // GitHub masks each line of a value separately.
    for (const line of text.split(/\r?\n/)) {
      if (line.length >= MIN_SECRET_LENGTH) {
        process.stdout.write(`::add-mask::${line}\n`);
      }
    }
  }
}

export function clearSecrets() {
  secrets.clear();
  ordered = [];
}

export function redact(text: string): string {
  let result = text;
  for (const secret of ordered) {
    result = result.split(secret).join(REDACTED);
  }
  return result;
}

const SENSITIVE_HEADER_NAMES = new Set(["authorization", "proxy-authorization", "cookie", "set-cookie"]);
const SENSITIVE_HEADER_PATTERN = /api[-_]?key|token|secret|password|session/i;

export function isSensitiveHeader(name: string): boolean {
  return SENSITIVE_HEADER_NAMES.has(name.toLowerCase()) || SENSITIVE_HEADER_PATTERN.test(name);
}

type ConsoleMethod = "log" | "info" | "warn" | "error" | "debug";

// Wraps the console so every printed argument is redacted. Returns a function that removes the wrapper.
export function installConsoleRedaction(
  target: Console = console,
  methods: ConsoleMethod[] = ["log", "info", "warn", "error", "debug"],
): () => void {
  const originals = methods.map((method) => [method, target[method]] as const);
  for (const [method, original] of originals) {
    target[method] = (...args: unknown[]) => {
      if (ordered.length === 0) {
        return original.apply(target, args);
      }
      // Format objects as the console would, then redact the text.
      return original.apply(
        target,
        args.map((arg) => redact(typeof arg === "string" ? arg : util.inspect(arg))),
      );
    };
  }
  return () => {
    for (const [method, original] of originals) {
      target[method] = original;
    }
  };
}
