import { SecretsConfigRaw } from "./models.mjs";

export enum Option {
  Interactive = "interactive",
  OnFailure = "onFailure",
}

// What a run does when a test unit fails: run the remaining test units, stop, or ask (interactive mode).
export type FailurePolicy = "continue" | "stop" | "ask";

// The answer to "a test unit failed: what now?": skip it and ask again at the next failure, continue without
// asking again, or stop the run.
export type FailureChoice = "skip" | "continue-all" | "stop";

export interface Options {
  [Option.Interactive]: boolean;
  [Option.OnFailure]: FailurePolicy;
}

// We return Secret Config Loader instead of config itself, so that we can reload it outside
// of this function, when we need to refresh the secrets (i.e. during the test re-run).
export type SecretConfigLoader = (() => Promise<SecretsConfigRaw>) | undefined;
