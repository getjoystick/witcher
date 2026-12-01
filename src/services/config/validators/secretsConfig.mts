import Ajv from "ajv";
import { SecretsConfigSchema } from "./schemas.mjs";

export const secretsConfigValidator = new Ajv().compile(SecretsConfigSchema);
