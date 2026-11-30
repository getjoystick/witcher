import { AnySchema, ErrorObject } from "ajv";

export const databaseConnectionOptionsValidator: AnySchema = {
  type: "object",
  properties: {
    dbms: { type: "string", enum: ["postgresql", "mysql"] },
    host: { type: "string" },
    port: { type: "number" },
    user: { type: "string" },
    password: { type: "string" },
    database: { type: "string" },
    sslCertificate: { type: "string" },
    sslCertificatePath: { type: "string" },
    ssl: { type: "boolean" },
  },
  required: ["dbms", "host", "user", "password", "database"],
  allOf: [
    {
      not: {
        anyOf: [{ required: ["sslCertificate", "sslCertificatePath"] }],
      },
    },
    {
      // ssl: false contradicts a CA certificate, which always enables TLS.
      not: {
        required: ["ssl"],
        properties: { ssl: { const: false } },
        anyOf: [{ required: ["sslCertificate"] }, { required: ["sslCertificatePath"] }],
      },
    },
  ],
  additionalProperties: false,
};

// "<path> <message>", naming the key for unknown-key errors (so a typo such as "statuscode" is easy to find).
export function formatValidationError(error: ErrorObject): string {
  const unknownKey = (error.params as { additionalProperty?: string }).additionalProperty;
  return `${error.instancePath} ${error.message}${unknownKey !== undefined ? `: "${unknownKey}"` : ""}`;
}
