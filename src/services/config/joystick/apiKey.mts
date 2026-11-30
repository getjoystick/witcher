import { JoystickProfile } from "./profileStorage.mjs";

export const API_KEY_ENV_VARIABLE = "WITCHER_API_KEY";

// The Joystick API key for a non-interactive run, from (in order) --apiKey, --profile or WITCHER_API_KEY.
// Error messages never include a key.
export function resolveJoystickApiKey(
  args: { apiKey?: string; profile?: string },
  env: Record<string, string | undefined>,
  loadProfile: () => JoystickProfile,
): string {
  // Empty values count as missing: an unset GitHub Actions secret is passed as "".
  const apiKey = args.apiKey || undefined;
  const profileName = args.profile || undefined;

  if (apiKey !== undefined && profileName !== undefined) {
    throw new Error("Pass either --apiKey or --profile, not both.");
  }
  if (apiKey !== undefined) {
    return apiKey;
  }

  if (profileName !== undefined) {
    const environments = loadProfile().environments;
    const matches = environments.filter((environment) => environment.name === profileName);
    if (matches.length === 0) {
      const names = [...new Set(environments.map((environment) => `"${environment.name}"`))];
      const saved = names.join(", ") || "none";
      throw new Error(`No saved Joystick environment named "${profileName}". Saved environments: ${saved}.`);
    }
    if (matches.length > 1) {
      throw new Error(
        `${matches.length} saved Joystick environments are named "${profileName}". Rename one in interactive mode or in ~/.witcher/.joystick.json.`,
      );
    }
    return matches[0].apiKey;
  }

  const fromEnv = env[API_KEY_ENV_VARIABLE] || undefined;
  if (fromEnv !== undefined) {
    return fromEnv;
  }

  throw new Error(
    `No Joystick API key. Use --profile <name> for an environment saved in interactive mode, set ${API_KEY_ENV_VARIABLE}, or pass --apiKey.`,
  );
}
