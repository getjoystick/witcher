import { errorMessage } from "./errors.mjs";
import { InvalidSetupConfigError } from "./services/config/validators/setupConfig.mjs";

describe("errorMessage", () => {
  it("is an Error's message", () => expect(errorMessage(new Error("boom"))).toBe("boom"));
  it("is the text of anything else", () => {
    expect(errorMessage("text")).toBe("text");
    expect(errorMessage(42)).toBe("42");
    expect(errorMessage(undefined)).toBe("undefined");
  });
  it("adds what is wrong for a config validation error", () => {
    expect(
      errorMessage(new InvalidSetupConfigError("Secrets config validation failed.", [' must NOT have x: "k"'])),
    ).toBe('Secrets config validation failed: must NOT have x: "k"');
    expect(errorMessage(new InvalidSetupConfigError("Setup config validation failed.", ["/a bad", "/b bad"]))).toBe(
      "Setup config validation failed: /a bad; /b bad",
    );
    expect(errorMessage(new InvalidSetupConfigError("No details.", []))).toBe("No details.");
  });
});
