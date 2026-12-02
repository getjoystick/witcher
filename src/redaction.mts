import util from "node:util";

// Keeps secrets out of Witcher's output. Values registered here (from WITCHER_VAR_* variables, the secrets file,
// captured variables marked sensitive and the Joystick API key) are replaced with [redacted] in everything printed
// through the console. Witcher does not emit GitHub's ::add-mask::, because that line itself contains the secret
// wherever stdout is redirected to a file rather than read by the runner.

export const REDACTED = "[redacted]";
// Shorter values would redact ordinary text such as "test" or "prod" (and are not plausible secrets).
const MIN_SECRET_LENGTH = 8;

const secrets = new Set<string>();
// Every form of every secret to replace, longest first, so a secret that contains another is replaced whole.
let ordered: string[] = [];

// The secret as written, and as JSON.stringify (assertion messages, reports) and util.inspect (logged objects)
// escape it: a quote, backslash or newline in a secret would otherwise slip past an exact match.
function formsOf(secret: string): string[] {
  return [secret, JSON.stringify(secret).slice(1, -1), util.inspect(secret).slice(1, -1)];
}

// Registers a secret: a string, number or Buffer, or every string and number inside an object or array (for example a
// captured variable marked sensitive, or a section of the secrets file).
export function registerSecret(value: unknown): void {
  // A Buffer (a bytea or binary column) is printed by its text, as ${ var } substitution does; not byte by byte.
  if (Buffer.isBuffer(value)) {
    registerSecret(value.toString());
    return;
  }
  if (Array.isArray(value)) {
    value.forEach(registerSecret);
    return;
  }
  if (value !== null && typeof value === "object") {
    Object.values(value).forEach(registerSecret);
    return;
  }
  if (typeof value !== "string" && typeof value !== "number") {
    return;
  }
  const text = String(value);
  if (text.length < MIN_SECRET_LENGTH || secrets.has(text)) {
    return;
  }
  secrets.add(text);
  ordered = [...new Set([...secrets].flatMap(formsOf))].sort((a, b) => b.length - a.length);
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
