import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { jest } from "@jest/globals";

// S1: the profile file holds Joystick API keys, but was created world-readable (0644 in a 0755 directory).

// Jest's process.env is a sandbox copy that os.homedir() ignores, so mock homedir: these tests must never touch
// the real ~/.witcher.
let home = "";
jest.unstable_mockModule("node:os", () => ({ ...os, default: { ...os, homedir: () => home }, homedir: () => home }));
const { getJoystickProfile, saveNewEnvironment } = await import("./profileStorage.mjs");
const mockedOs = await import("node:os");

const mode = (p: string) => fs.statSync(p).mode & 0o777;

beforeEach(() => {
  home = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "witcher-home-"));
  // Refuse to run if the mock did not take effect.
  if (mockedOs.homedir() !== home || os.homedir() === home) {
    throw new Error("os.homedir() is not mocked; refusing to touch the real home directory");
  }
});
afterEach(() => {
  fs.rmSync(home, { recursive: true, force: true });
});

const dir = () => path.join(home, ".witcher");
const file = () => path.join(home, ".witcher", ".joystick.json");

describe("profile file permissions (S1)", () => {
  it("creates the directory as 0700 and the file as 0600", () => {
    getJoystickProfile();
    expect(mode(dir())).toBe(0o700);
    expect(mode(file())).toBe(0o600);
  });

  it("tightens an existing world-readable directory and file", () => {
    fs.mkdirSync(dir());
    fs.writeFileSync(file(), JSON.stringify({ environments: [] }));
    fs.chmodSync(dir(), 0o755);
    fs.chmodSync(file(), 0o644);

    getJoystickProfile();

    expect(mode(dir())).toBe(0o700);
    expect(mode(file())).toBe(0o600);
  });

  it("keeps the file 0600 after saving an environment", () => {
    saveNewEnvironment({ name: "test-env", apiKey: "dummy", configs: [] });
    expect(mode(file())).toBe(0o600);
    expect(getJoystickProfile().environments.map((e) => e.name)).toEqual(["test-env"]);
  });
});
