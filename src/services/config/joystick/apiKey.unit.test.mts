import { resolveJoystickApiKey } from "./apiKey.mjs";
import { JoystickProfile } from "./profileStorage.mjs";

// S2: in non-interactive mode the Joystick API key could only be passed as --apiKey, which leaks it into shell
// history and `ps`. It can now also come from WITCHER_API_KEY or a saved profile (--profile).
const profile: JoystickProfile = {
  environments: [
    { id: 1, name: "dev1", apiKey: "key-dev1", configs: [] },
    { id: 2, name: "prod", apiKey: "key-prod-a", configs: [] },
    { id: 3, name: "prod", apiKey: "key-prod-b", configs: [] },
  ],
};
const loadProfile = () => profile;
const resolve = (args: { apiKey?: string; profile?: string }, env: Record<string, string | undefined> = {}) =>
  resolveJoystickApiKey(args, env, loadProfile);

describe("resolveJoystickApiKey (S2)", () => {
  it("uses --apiKey", () => {
    expect(resolve({ apiKey: "cli-key" }, { WITCHER_API_KEY: "env-key" })).toBe("cli-key");
  });

  it("uses WITCHER_API_KEY when no option is given", () => {
    expect(resolve({}, { WITCHER_API_KEY: "env-key" })).toBe("env-key");
  });

  it("uses the saved profile named by --profile, ahead of WITCHER_API_KEY", () => {
    expect(resolve({ profile: "dev1" }, { WITCHER_API_KEY: "env-key" })).toBe("key-dev1");
  });

  it("treats empty values as missing (an unset GitHub secret arrives as an empty string)", () => {
    expect(resolve({ apiKey: "" }, { WITCHER_API_KEY: "env-key" })).toBe("env-key");
    expect(() => resolve({ apiKey: "" }, { WITCHER_API_KEY: "" })).toThrow(/No Joystick API key/);
  });

  it("explains every way to pass the key when none is given", () => {
    expect(() => resolve({})).toThrow(/--profile.*WITCHER_API_KEY.*--apiKey/s);
  });

  it("refuses --apiKey together with --profile", () => {
    expect(() => resolve({ apiKey: "cli-key", profile: "dev1" })).toThrow(/either --apiKey or --profile/);
  });

  it("names the saved profiles when the profile is not found, without printing any key", () => {
    let message = "";
    try {
      resolve({ profile: "staging" });
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toMatch(/No saved Joystick environment named "staging"/);
    expect(message).toContain("dev1");
    expect(message).not.toMatch(/key-/);
  });

  it("refuses an ambiguous profile name, without printing any key", () => {
    let message = "";
    try {
      resolve({ profile: "prod" });
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toMatch(/2 saved Joystick environments are named "prod"/);
    expect(message).not.toMatch(/key-/);
  });
});
