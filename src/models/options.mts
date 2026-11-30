import { SecretsConfigRaw } from "./models.mjs";

export enum Option {
  Interactive = "interactive",
  StopOnFailure = "stopOnFailure",
}

export interface Options {
  [Option.Interactive]: boolean;
  [Option.StopOnFailure]: boolean;
}

// We return Secret Config Loader instead of config itself, so that we can reload it outside
// of this function, when we need to refresh the secrets (i.e. during the test re-run).
export type SecretConfigLoader = (() => Promise<SecretsConfigRaw>) | undefined;
