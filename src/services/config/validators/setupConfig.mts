import Ajv from "ajv";
import { SetupConfigSchema } from "./schemas.mjs";

export default new Ajv().compile(SetupConfigSchema);

export class InvalidSetupConfigError extends Error {
  constructor(
    message: string,
    public readonly errors?: string[],
  ) {
    super(message);
    this.name = "InvalidSetupConfigError";
  }
}
