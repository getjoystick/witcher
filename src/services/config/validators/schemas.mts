import { Static, Type, TSchema } from "typebox";

// M3: the config schemas, written once. The Ajv validators compile these, the config types in models.mts are
// Static<> of them, and `npm run schemas` writes them to schemas/*.json for editors.
// Properties are declared in the original order: Ajv reports the first error it finds, so the order decides which
// error a user sees.
// Keywords TypeBox has no native form for (oneOf, enum with type, not/required rules) are passed as raw fragments,
// so validation and Ajv's error messages stay as they were.

// An object with any keys and values, such as headers or a query filter.
const AnyObject = () => Type.Record(Type.String(), Type.Unknown());

// Lets a config file name its JSON Schema for editor autocompletion.
const SchemaKey = Type.Optional(Type.String({ description: "The JSON Schema for this file, for editors." }));

export const DatabaseConnectionOptionsSchema = Type.Object(
  {
    dbms: Type.Unsafe<"postgresql" | "mysql">({ type: "string", enum: ["postgresql", "mysql"] }),
    host: Type.String(),
    port: Type.Optional(Type.Number()),
    user: Type.String(),
    password: Type.String(),
    database: Type.String(),
    sslCertificate: Type.Optional(Type.String()),
    sslCertificatePath: Type.Optional(Type.String()),
    ssl: Type.Optional(Type.Boolean()),
  },
  {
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
  },
);

export const DebugResponseOptionsSchema = Type.Object(
  {
    showRequestErrors: Type.Optional(Type.Boolean()),
    showBody: Type.Optional(Type.Boolean()),
    showHeaders: Type.Optional(Type.Boolean()),
    showStatusCode: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);

export const TestRunnerOptionsSchema = Type.Object(
  {
    debugResponseOptions: Type.Optional(DebugResponseOptionsSchema),
    // Default request timeout for every test unit, in milliseconds. Default 30000.
    requestTimeoutMs: Type.Optional(Type.Integer({ minimum: 1 })),
  },
  { additionalProperties: false },
);

export const SetupConfigSchema = Type.Object(
  {
    $schema: SchemaKey,
    testUnitsConfigs: Type.Array(Type.String()),
    databaseConnectionOptions: Type.Optional(DatabaseConnectionOptionsSchema),
    initialTestRunVariables: Type.Optional(AnyObject()),
    testRunnerOptions: Type.Optional(TestRunnerOptionsSchema),
  },
  { additionalProperties: false },
);

// Like the setup and test units configs, the secrets config rejects unknown root keys.
export const SecretsConfigSchema = Type.Object(
  {
    $schema: SchemaKey,
    databaseConnectionOptions: Type.Optional(DatabaseConnectionOptionsSchema),
    // Merged key by key into the setup config's initialTestRunVariables (the secrets file wins).
    initialTestRunVariables: Type.Optional(AnyObject()),
  },
  // Unknown keys are rejected: a typo such as "databaseConnectionOption" used to disable database checks silently.
  { additionalProperties: false },
);

export const EndpointDetailsSchema = Type.Object(
  {
    method: Type.String(),
    url: Type.String(),
    headers: Type.Optional(AnyObject()),
    body: Type.Optional(Type.Unknown()),
    // Request timeout for this test unit, in milliseconds. Overrides testRunnerOptions.requestTimeoutMs.
    timeoutMs: Type.Optional(Type.Integer({ minimum: 1 })),
  },
  { additionalProperties: false },
);

// A filter condition (see services/db/filter.mts): a scalar for =, null for IS NULL, or an object of operators.
// One schema, not anyOf, so Ajv names an unknown operator: "/.../countFilter/Name must NOT have additional
// properties: "ilike"". The object keywords apply only when the value is an object.
type FilterScalar = string | number | boolean;
export type FilterCondition =
  | FilterScalar
  | null
  | {
      "!="?: FilterScalar | null;
      ">"?: string | number;
      ">="?: string | number;
      "<"?: string | number;
      "<="?: string | number;
      like?: string;
    };
const Ordered = { type: ["string", "number"] };
export const FilterConditionSchema = Type.Unsafe<FilterCondition>({
  type: ["string", "number", "boolean", "null", "object"],
  minProperties: 1,
  properties: {
    "!=": { type: ["string", "number", "boolean", "null"] },
    ">": Ordered,
    ">=": Ordered,
    "<": Ordered,
    "<=": Ordered,
    like: { type: "string" },
  },
  additionalProperties: false,
});
// Column name -> condition. All conditions must be true.
const Filter = (options: { minProperties?: number } = {}) => Type.Record(Type.String(), FilterConditionSchema, options);

export const ResponseVariableSchema = Type.Object(
  {
    variableName: Type.String(),
    // Optional: "response" is the default.
    source: Type.Optional(Type.Literal("response")),
    path: Type.String(),
    // Do not print the value; redact it from all later output.
    sensitive: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);

// A value read from one database row: the filter must match exactly one row.
export const DbVariableSchema = Type.Object(
  {
    variableName: Type.String(),
    source: Type.Literal("db"),
    tableName: Type.String(),
    schemaName: Type.Optional(Type.String()),
    queryFilter: Filter({ minProperties: 1 }),
    column: Type.String(),
    sensitive: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);

// if/then/else rather than anyOf, so Ajv reports the errors of the one form that applies.
export const PathToVariableMapSchema = Type.Unsafe<
  Static<typeof ResponseVariableSchema> | Static<typeof DbVariableSchema>
>({
  if: { type: "object", required: ["source"], properties: { source: { const: "db" } } },
  then: DbVariableSchema,
  else: ResponseVariableSchema,
});

export const AssertionSchema = Type.Object(
  {
    path: Type.String(),
    assertion: Type.String(),
  },
  { additionalProperties: false },
);

export const RowCheckSchema = Type.Object(
  {
    queryFilter: Type.Optional(Filter()),
    // Typed as assertion strings: validateConfigsAndExtractTestSet rejects other values before a test runs.
    columnChecks: Type.Optional(Type.Unsafe<Record<string, string>>(AnyObject())),
    rowCountAssertion: Type.Optional(Type.String()),
  },
  {
    anyOf: [
      { required: ["columnChecks"] },
      { required: ["rowCountAssertion"] },
      { required: ["rowCountAssertion", "columnChecks"] },
    ],
    additionalProperties: false,
  },
);

export const TableToCheckSchema = Type.Object(
  {
    tableName: Type.String(),
    schemaName: Type.Optional(Type.String()),
    rowChecks: Type.Optional(Type.Array(RowCheckSchema)),
    expectedRowCountChange: Type.Optional(Type.Number()),
    // Count only the rows that match, before and after the request. Without it, the whole table is counted.
    countFilter: Type.Optional(Filter({ minProperties: 1 })),
  },
  { additionalProperties: false, dependencies: { countFilter: ["expectedRowCountChange"] } },
);

const StatusCode = { type: "integer", minimum: 100, maximum: 599 };

// A code, or a list of codes, "NNN-NNN" ranges and "Nxx" classes.
export const StatusCodeSchema = Type.Unsafe<number | (string | number)[]>({
  oneOf: [
    StatusCode,
    {
      type: "array",
      minItems: 1,
      items: {
        oneOf: [StatusCode, { type: "string", pattern: "^([1-5]\\d{2}(-[1-5]\\d{2})?|[1-5][xX]{2})$" }],
      },
    },
  ],
});

export const ValidationSchema = Type.Object(
  {
    assertions: Type.Optional(Type.Array(AssertionSchema)),
    tablesToCheck: Type.Optional(Type.Array(TableToCheckSchema)),
    // Optional. If not present, then expecting 200.
    statusCode: Type.Optional(StatusCodeSchema),
    tablesHaveNoUnexpectedRowCountChanges: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);

export const TestConfigSchema = Type.Object(
  {
    name: Type.String(),
    description: Type.Optional(Type.String()),
    waitForMs: Type.Optional(Type.Number({ minimum: 0 })),
    endpointDetails: EndpointDetailsSchema,
    variablesToSet: Type.Optional(Type.Array(PathToVariableMapSchema)),
    validation: Type.Optional(ValidationSchema),
  },
  { additionalProperties: false },
);

export const TestUnitsConfigSchema = Type.Object(
  {
    $schema: SchemaKey,
    testUnits: Type.Array(TestConfigSchema),
  },
  { additionalProperties: false },
);

// The documents written to schemas/*.json: the schema plus the keys an editor uses to identify it.
// Kept out of the schemas above because Ajv's default instance only knows the draft-07 meta-schema.
export function schemaFiles(): Record<string, TSchema & { $id: string; title: string }> {
  const document = (fileName: string, title: string, schema: TSchema) => ({
    $schema: "http://json-schema.org/draft-07/schema#",
    $id: `https://unpkg.com/witcher/schemas/${fileName}`,
    title,
    ...schema,
  });
  return {
    "setup.schema.json": document("setup.schema.json", "Witcher setup config", SetupConfigSchema),
    "test-units.schema.json": document("test-units.schema.json", "Witcher test units config", TestUnitsConfigSchema),
    "secrets.schema.json": document("secrets.schema.json", "Witcher secrets config", SecretsConfigSchema),
  };
}
