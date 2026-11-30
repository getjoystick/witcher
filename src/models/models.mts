// TEST UNIT
export type TestUnitsConfigRaw = {
  testUnits: TestConfig[];
};

export type TestConfig = {
  name: string;
  description?: string;
  validation?: {
    statusCode?: number | (string | number)[]; // Optional. If not present, then expecting 200
    tablesToCheck?: TableToCheck[]; // Optional.
    assertions?: Assertion[]; // Optional.
    tablesHaveNoUnexpectedRowCountChanges?: boolean; // Optional.
  };
  endpointDetails: EndpointDetails;
  variablesToSet?: PathToVariableMap[];
  waitForMs?: number;
};

export type EndpointDetails = {
  method: string;
  url: string;
  headers: { [key: string]: string };
  // Request timeout for this test unit, in milliseconds. Overrides testRunnerOptions.requestTimeoutMs.
  timeoutMs?: number;
  body?: unknown;
};

export type Assertion = {
  path: string;
  assertion: string;
};

export type TableToCheck = {
  tableName: string;
  schemaName?: string;
  rowChecks?: RowCheck[];
  expectedRowCountChange?: number;
};

export type RowCheck = {
  queryFilter?: { [key: string]: unknown };
  columnChecks: { [key: string]: string };
  rowCountAssertion?: string;
};

export type PathToVariableMap = {
  variableName: string;
  path: string;
  // Do not print the value; redact it from all later output.
  sensitive?: boolean;
};

// COMMON

export type TestRunVariables = { [key: string]: string };

// SETUP

export type SetupConfigRaw = {
  testUnitsConfigs: string[];
  databaseConnectionOptions?: DatabaseConnectionOptions;
  initialTestRunVariables?: TestRunVariables;
  testRunnerOptions?: TestRunnerOptions;
};

type DatabaseConnectionSslCertificatePath = { sslCertificatePath?: string };
type DatabaseConnectionSslCertificate = { sslCertificate?: string };
type DatabaseConnectionOptionsNoCert = {
  dbms: "postgresql" | "mysql";
  host: string;
  port?: number;
  ssl?: boolean;
  user: string;
  password: string;
  database: string;
};
export type DatabaseConnectionOptions = DatabaseConnectionOptionsNoCert &
  (DatabaseConnectionSslCertificatePath | DatabaseConnectionSslCertificate);

export type StandardizedDatabaseConnectionOptions = DatabaseConnectionOptionsNoCert & DatabaseConnectionSslCertificate;

export type TestRunnerOptions = {
  debugResponseOptions?: DebugResponseOptions;
  // Default request timeout for every test unit, in milliseconds. Default 30000.
  requestTimeoutMs?: number;
};

export type DebugResponseOptions = {
  showRequestErrors?: boolean;
  showBody: boolean;
  showHeaders: boolean;
  showStatusCode: boolean;
};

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
export type SecretsConfigRaw = {
  databaseConnectionOptions?: DatabaseConnectionOptions;
  // Merged key by key into the setup config's initialTestRunVariables (the secrets file wins).
  initialTestRunVariables?: TestRunVariables;
};
