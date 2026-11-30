import { AnySchema } from "ajv";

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
