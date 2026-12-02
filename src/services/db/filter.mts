// The WHERE clause of countFilter, rowChecks[].queryFilter and DB variable captures (one grammar, both databases).
// Each key is a column name; each value is a condition, and all conditions must be true:
//   "abc", 42, true      -> "col" = $n
//   null                 -> "col" IS NULL
//   { "!=": null }       -> "col" IS NOT NULL
//   { "<op>": v, ... }   -> "col" <op> $n AND ... (op: !=, >, >=, <, <=, like)
// Column names are quoted by the caller's identifier function. Values are always bound parameters. The SQL operator
// comes from the map below, never from config text: the config's keys pass through variable substitution too.

export type Filter = Record<string, unknown>;

type Scalar = string | number | boolean;
type OperandType = "string" | "number" | "boolean" | "null";

const FILTER_OPERATORS: Record<string, { sql: string; operands: OperandType[] }> = {
  "!=": { sql: "<>", operands: ["string", "number", "boolean", "null"] },
  ">": { sql: ">", operands: ["string", "number"] },
  ">=": { sql: ">=", operands: ["string", "number"] },
  "<": { sql: "<", operands: ["string", "number"] },
  "<=": { sql: "<=", operands: ["string", "number"] },
  like: { sql: "LIKE", operands: ["string"] },
};
const OPERATOR_NAMES = Object.keys(FILTER_OPERATORS).join(", ");

const operandType = (value: unknown): OperandType | undefined => {
  if (value === null) return "null";
  const type = typeof value;
  return type === "string" || type === "number" || type === "boolean" ? type : undefined;
};

const isScalar = (value: unknown): value is Scalar | null => operandType(value) !== undefined;

// A filter for messages: '{"EnvironmentId":42}'.
export const describeFilter = (filter: Filter): string => `'${JSON.stringify(filter)}'`;

// The SQL conditions for one column of a filter. bind(value) adds a parameter and returns its placeholder.
function columnConditions(
  column: string,
  quoted: string,
  condition: unknown,
  bind: (value: unknown) => string,
): string[] {
  if (condition === null) return [`${quoted} IS NULL`];
  if (isScalar(condition)) return [`${quoted} = ${bind(condition)}`];
  if (typeof condition !== "object" || Array.isArray(condition)) {
    throw new TypeError(
      `Filter value for column "${column}" must be a string, number, boolean, null or an operator object ` +
        `such as { "like": "%abc%" }. Got: ${JSON.stringify(condition) ?? typeof condition}.`,
    );
  }
  const operators = Object.entries(condition as Record<string, unknown>);
  if (operators.length === 0) {
    throw new Error(`Filter for column "${column}" has no operator.`);
  }
  return operators.map(([operator, operand]) => {
    if (!Object.hasOwn(FILTER_OPERATORS, operator)) {
      throw new Error(`Unknown filter operator "${operator}" for column "${column}". Use one of: ${OPERATOR_NAMES}.`);
    }
    const { sql, operands } = FILTER_OPERATORS[operator];
    const type = operandType(operand);
    if (type === undefined || !operands.includes(type)) {
      throw new TypeError(
        `Filter operator "${operator}" for column "${column}" needs a ${operands.join(" or ")} value. ` +
          `Got: ${JSON.stringify(operand) ?? typeof operand}.`,
      );
    }
    return operand === null ? `${quoted} IS NOT NULL` : `${quoted} ${sql} ${bind(operand)}`;
  });
}

// " WHERE ..." (with a leading space) and its parameters, or "" for no filter.
// placeholder(n) gives the n-th placeholder, from 1: "$n" for PostgreSQL, "?" for MySQL.
export function buildWhere(
  filter: Filter | undefined,
  quoteIdentifier: (name: string) => string,
  placeholder: (n: number) => string,
): { sql: string; params: unknown[] } {
  const conditions: string[] = [];
  const params: unknown[] = [];
  const bind = (value: unknown): string => {
    params.push(value);
    return placeholder(params.length);
  };

  for (const [column, condition] of Object.entries(filter ?? {})) {
    conditions.push(...columnConditions(column, quoteIdentifier(column), condition, bind));
  }

  return { sql: conditions.length > 0 ? ` WHERE ${conditions.join(" AND ")}` : "", params };
}
