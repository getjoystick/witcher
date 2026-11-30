import { homedir } from "node:os";
import fs from "node:fs";
import path from "node:path";

export type JoystickConfig = {
  name: string;
};
export type JoystickEnvironment = {
  id: number;
  name: string;
  apiKey: string;
  configs: JoystickConfig[];
};
export type JoystickProfile = {
  environments: JoystickEnvironment[];
};

const PROJECT_DIR_NAME = `.witcher`;
const DIR_MODE = 0o700;
const FILE_MODE = 0o600;

function prepareJoystickConfigFile() {
  const homeDirectory = homedir();

  // The profile holds Joystick API keys, so only the owner may read it. Modes given on creation are reduced by
  // the umask and never apply to existing files, so chmod on every use (this also fixes files from older versions).
  const projectDir = path.join(homeDirectory, PROJECT_DIR_NAME);
  if (!fs.existsSync(projectDir)) {
    fs.mkdirSync(projectDir, { mode: DIR_MODE });
  }
  fs.chmodSync(projectDir, DIR_MODE);

  const joystickConfigFile = path.join(projectDir, "/.joystick.json");

  if (!fs.existsSync(joystickConfigFile)) {
    fs.writeFileSync(joystickConfigFile, JSON.stringify({ environments: [] }), { mode: FILE_MODE });
  }
  fs.chmodSync(joystickConfigFile, FILE_MODE);

  return joystickConfigFile;
}
export function getJoystickProfile(): JoystickProfile {
  return JSON.parse(fs.readFileSync(prepareJoystickConfigFile(), "utf-8"));
}

export function writeJoystickProfile(config: JoystickProfile) {
  fs.writeFileSync(prepareJoystickConfigFile(), JSON.stringify(config), { mode: FILE_MODE });
}

export function saveNewEnvironment(env: Omit<JoystickEnvironment, "id">) {
  const joystickConfig = getJoystickProfile();
  const envTracked = {
    ...env,
    id: Math.max(...joystickConfig.environments.map((env) => env.id), 0) + 1,
  };
  joystickConfig.environments.push(envTracked);

  writeJoystickProfile(joystickConfig);

  return envTracked;
}

export function saveNewConfig(saveToEnv: JoystickEnvironment, config: JoystickConfig) {
  const joystickConfig = getJoystickProfile();
  const environmentInx = joystickConfig.environments.findIndex((env) => env.id === saveToEnv.id);

  if (environmentInx === -1) {
    throw new Error(`Environment with id ${saveToEnv.id} not found`);
  }

  joystickConfig.environments[environmentInx].configs = [
    ...joystickConfig.environments[environmentInx].configs,
    config,
  ];

  writeJoystickProfile(joystickConfig);
}
