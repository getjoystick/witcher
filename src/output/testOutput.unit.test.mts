import { jest } from "@jest/globals";
import { fail, startRecording, stopRecording, stripEmojiPrefix } from "./testOutput.mjs";

afterEach(() => {
  stopRecording();
  jest.restoreAllMocks();
});

describe("stripEmojiPrefix", () => {
  it.each([
    ['🛂 ❌ Assertion Failed for "p": x', 'Assertion Failed for "p": x'],
    ["🗄️  ❌ Table 't': row count did not change", "Table 't': row count did not change"],
    ["🔗❌ ECONNREFUSED - connect ECONNREFUSED 127.0.0.1:1", "ECONNREFUSED - connect ECONNREFUSED 127.0.0.1:1"],
    [
      "❌❌❌ Error: t - Status Code Check Failed! (Expected: 200 | Got: 503)",
      "Error: t - Status Code Check Failed! (Expected: 200 | Got: 503)",
    ],
    ["Plain message", "Plain message"],
    ["Got \x1b[36;1m503\x1b[0m here", "Got 503 here"],
  ])("%j -> %j", (input, expected) => expect(stripEmojiPrefix(input)).toBe(expected));
});

describe("fail", () => {
  it("prints the message unchanged, on stderr by default or on the given stream", () => {
    const errors: unknown[] = [];
    const infos: unknown[] = [];
    jest.spyOn(console, "error").mockImplementation((m: unknown) => void errors.push(m));
    jest.spyOn(console, "info").mockImplementation((m: unknown) => void infos.push(m));
    fail("🛂 ❌ a");
    fail("❌❌❌ b", "info");
    expect(errors).toEqual(["🛂 ❌ a"]);
    expect(infos).toEqual(["❌❌❌ b"]);
  });

  it("records failures, without prefixes, only while recording", () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    fail("🛂 ❌ before");
    startRecording();
    fail("🛂 ❌ one");
    fail("🔗❌ two");
    expect(stopRecording()).toEqual(["one", "two"]);
    fail("🛂 ❌ after");
    startRecording();
    expect(stopRecording()).toEqual([]);
  });
});
