import { jest } from "@jest/globals";
import { AxiosResponse } from "axios";
import { clearSecrets, redact, registerSecret } from "./redaction.mjs";
import { setTestRunVariablesFromResponse } from "./helpers.mjs";
import JoystickLoader from "./services/config/joystick/loader.mjs";

afterEach(() => {
  clearSecrets();
  jest.restoreAllMocks();
});

describe("secrets registered from other sources (S3)", () => {
  it("treats the Joystick API key as a secret", () => {
    new JoystickLoader("joystick-key-abcdef", "config-id");
    expect(redact("key=joystick-key-abcdef")).toBe("key=[redacted]");
  });

  it("does not print the first 20 characters of a captured value that is a known secret", () => {
    const secret = "a-registered-secret-longer-than-20";
    registerSecret(secret);
    const lines: string[] = [];
    jest.spyOn(console, "log").mockImplementation((...args: unknown[]) => void lines.push(args.join(" ")));

    const variables: Record<string, unknown> = {};
    setTestRunVariablesFromResponse(variables, [{ variableName: "copy", path: "responseBody.value" }], {
      data: { value: secret },
      headers: {},
    } as unknown as AxiosResponse);

    expect(variables.copy).toBe(secret);
    expect(lines.join("\n")).not.toContain(secret.substring(0, 20));
    expect(lines.join("\n")).toContain("[redacted]");
  });
});
