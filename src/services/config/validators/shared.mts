import { AnySchema, ErrorObject } from "ajv";
import { DatabaseConnectionOptionsSchema } from "./schemas.mjs";

export const databaseConnectionOptionsValidator: AnySchema = DatabaseConnectionOptionsSchema;

// "<path> <message>", naming the key for unknown-key errors (so a typo such as "statuscode" is easy to find).
export function formatValidationError(error: ErrorObject): string {
  const unknownKey = (error.params as { additionalProperty?: string }).additionalProperty;
  return `${error.instancePath} ${error.message}${unknownKey !== undefined ? `: "${unknownKey}"` : ""}`;
}
