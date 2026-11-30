import { afterEach, beforeEach, describe, expect, it, test } from "@jest/globals";
import { colorize, detectColorSupport, isColorEnabled, setColorEnabled, stripAnsi } from "./colors.mjs";

describe("colorize", () => {
  let initial: boolean;

  beforeEach(() => {
    initial = isColorEnabled();
  });

  afterEach(() => {
    setColorEnabled(initial);
  });

  test("wraps the text in the style's code and a reset when colour is on", () => {
    setColorEnabled(true);
    expect(isColorEnabled()).toBe(true);
    expect(colorize("503", "highlight")).toBe("\x1b[36;1m503\x1b[0m");
    expect(colorize("ok", "success")).toBe("\x1b[32mok\x1b[0m");
    expect(colorize("no", "failure")).toBe("\x1b[31mno\x1b[0m");
  });

  test("returns the text unchanged when colour is off", () => {
    setColorEnabled(false);
    expect(isColorEnabled()).toBe(false);
    expect(colorize("503", "highlight")).toBe("503");
  });
});

describe("detectColorSupport", () => {
  test("is off when NO_COLOR is set to a non-empty value", () => {
    expect(detectColorSupport({ NO_COLOR: "1" }, true)).toBe(false);
  });

  test("ignores an empty NO_COLOR", () => {
    expect(detectColorSupport({ NO_COLOR: "" }, true)).toBe(true);
  });

  test("is off when stdout is not a TTY", () => {
    expect(detectColorSupport({}, false)).toBe(false);
    expect(detectColorSupport({}, undefined)).toBe(false);
  });

  test("is on for a TTY without NO_COLOR", () => {
    expect(detectColorSupport({}, true)).toBe(true);
  });
});

describe("stripAnsi", () => {
  it("removes colour codes anywhere in the text", () => {
    expect(stripAnsi("Got \x1b[36;1m503\x1b[0m, \x1b[31mred\x1b[0m")).toBe("Got 503, red");
    expect(stripAnsi("plain")).toBe("plain");
  });
});
