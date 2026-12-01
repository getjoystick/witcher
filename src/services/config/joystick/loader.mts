import { formatValidationError } from "../validators/shared.mjs";
import { Joystick } from "@getjoystick/joystick-js";
import { ResilientClientOptions, ResilientJoystickApiClient } from "./apiClient.mjs";
import { ConfigLoader } from "../loaderInterface.mjs";
import { registerSecret } from "../../../redaction.mjs";
import { SetupConfigRaw, TestUnitsConfigRaw } from "../../../models/models.mjs";
import setupConfigValidator, { InvalidSetupConfigError } from "../validators/setupConfig.mjs";

export default class JoystickLoader implements ConfigLoader {
  private joystick: Joystick;

  constructor(
    apiKey: string,
    private configName: string,
    // For tests: where the Joystick API is, and how long to wait.
    clientOptions: Partial<ResilientClientOptions> = {},
  ) {
    // Keep the key out of the output, for example in an error that carries the request headers.
    registerSecret(apiKey);
    this.joystick = new Joystick(
      {
        apiKey,
        options: {
          // Every test run should retrieve the latest config
          cacheExpirationSeconds: 0,
        },
      },
      // With a timeout and retries: the SDK's own client waits forever on a slow or dropped connection.
      { apiClient: new ResilientJoystickApiClient(apiKey, clientOptions) },
    );
  }
  async loadTestUnitsConfigs<TContentId extends string>(testUnitConfigs: TContentId[]): Promise<TestUnitsConfigRaw[]> {
    console.log(`Loading ${testUnitConfigs.length} test units configs from Joystick...`);
    // One request per config, in parallel: a combined request waits for the slowest config, and a retry would
    // fetch them all again. In the order of the setup config.
    return Promise.all(testUnitConfigs.map((config) => this.joystick.getContent<TestUnitsConfigRaw>(config)));
  }

  async loadAndValidateRootConfig(): Promise<SetupConfigRaw> {
    console.log(`Loading the setup config "${this.configName}" from Joystick...`);
    const setup = await this.joystick.getContent<SetupConfigRaw>(this.configName);
    if (!setupConfigValidator(setup)) {
      throw new InvalidSetupConfigError(
        `Setup config validation failed.`,
        setupConfigValidator.errors?.map((error) => {
          return formatValidationError(error);
        }) || [],
      );
    }
    return setup as SetupConfigRaw;
  }
}
