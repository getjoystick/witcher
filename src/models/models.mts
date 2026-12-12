import { Static } from "typebox";
import {
  AssertionSchema,
  DatabaseConnectionOptionsSchema,
  DebugResponseOptionsSchema,
  EndpointDetailsSchema,
  PathToVariableMapSchema,
  ResponseVariableSchema,
  DbVariableSchema,
  RowCheckSchema,
  SecretsConfigSchema,
  SetupConfigSchema,
  TableToCheckSchema,
  TestConfigSchema,
  TestRunnerOptionsSchema,
  TestUnitsConfigSchema,
} from "../services/config/validators/schemas.mjs";

// The config types are derived from the schemas in schemas.mts (M3), so the two cannot drift apart.

// TEST UNIT
export type TestUnitsConfigRaw = Static<typeof TestUnitsConfigSchema>;
export type TestConfig = Static<typeof TestConfigSchema>;
export type EndpointDetails = Static<typeof EndpointDetailsSchema>;
export type Assertion = Static<typeof AssertionSchema>;
export type TableToCheck = Static<typeof TableToCheckSchema>;
export type RowCheck = Static<typeof RowCheckSchema>;
export type PathToVariableMap = Static<typeof PathToVariableMapSchema>;
export type ResponseVariable = Static<typeof ResponseVariableSchema>;
export type DbVariable = Static<typeof DbVariableSchema>;

// COMMON

export type TestRunVariables = { [key: string]: string };

// SETUP

export type SetupConfigRaw = Static<typeof SetupConfigSchema>;

export type DatabaseConnectionOptions = Static<typeof DatabaseConnectionOptionsSchema>;

// The connection options after a certificate path has been read into sslCertificate.
export type StandardizedDatabaseConnectionOptions = {
  dbms: "postgresql" | "mysql";
  host: string;
  port?: number;
  ssl?: boolean;
  user: string;
  password: string;
  database: string;
  sslCertificate?: string;
};

export type TestRunnerOptions = Static<typeof TestRunnerOptionsSchema>;

export type DebugResponseOptions = Static<typeof DebugResponseOptionsSchema>;

export type ParsedValue = string | number | boolean | null | undefined;

// TODO: Can make a generic validation object that specifies the part and expected value.
// {
//     "validate": "response.statusCode",   // what part to validate
//     "expectedValue": 200                 // What is the expected value
// },
// {
//     "validate": "databaseTables",
//     "expectedValue": TablesToCheck[]
// }

// SECRETS
export type SecretsConfigRaw = Static<typeof SecretsConfigSchema>;
