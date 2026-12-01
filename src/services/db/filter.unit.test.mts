import { buildWhere, describeFilter } from "./filter.mjs";

// PostgreSQL-style quoting and numbered placeholders, to read the SQL easily.
const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;
const pg = (filter: Record<string, unknown> | undefined) => buildWhere(filter, quote, (n) => `$${n}`);
const my = (filter: Record<string, unknown> | undefined) => buildWhere(filter, quote, () => "?");

describe("buildWhere", () => {
  it("returns no clause for no filter or an empty filter", () => {
    expect(pg(undefined)).toEqual({ sql: "", params: [] });
    expect(pg({})).toEqual({ sql: "", params: [] });
  });

  it("compares scalars with =, as bound parameters", () => {
    expect(pg({ a: "x", b: 2, c: true })).toEqual({
      sql: ' WHERE "a" = $1 AND "b" = $2 AND "c" = $3',
      params: ["x", 2, true],
    });
  });

  it("uses ? placeholders for MySQL", () => {
    expect(my({ a: "x", b: { ">": 1, "<": 5 } })).toEqual({
      sql: ' WHERE "a" = ? AND "b" > ? AND "b" < ?',
      params: ["x", 1, 5],
    });
  });

  it("turns null into IS NULL, and != null into IS NOT NULL, without a parameter", () => {
    expect(pg({ a: null, b: { "!=": null }, c: 1 })).toEqual({
      sql: ' WHERE "a" IS NULL AND "b" IS NOT NULL AND "c" = $1',
      params: [1],
    });
  });

  it.each([
    ["!=", "<>"],
    [">", ">"],
    [">=", ">="],
    ["<", "<"],
    ["<=", "<="],
    ["like", "LIKE"],
  ])("maps operator %s to SQL %s", (operator, sql) => {
    expect(pg({ col: { [operator]: "v" } })).toEqual({ sql: ` WHERE "col" ${sql} $1`, params: ["v"] });
  });

  it("joins several operators on one column with AND", () => {
    expect(pg({ id: { ">=": 10, "<": 20 } })).toEqual({ sql: ' WHERE "id" >= $1 AND "id" < $2', params: [10, 20] });
  });

  it("quotes every column name", () => {
    expect(pg({ 'we"ird': 1 }).sql).toBe(' WHERE "we""ird" = $1');
  });

  it.each([["ilike"], ["__proto__"], ["constructor"], ["toString"], ["="], ["OR 1=1 --"]])(
    "rejects the unknown operator %s",
    (operator) => {
      // JSON.parse, so "__proto__" is an own key, as it is in a parsed config.
      const filter = JSON.parse(JSON.stringify({ Name: {} }).replace("{}", `{${JSON.stringify(operator)}: "x"}`));
      expect(() => pg(filter)).toThrow(
        `Unknown filter operator "${operator}" for column "Name". Use one of: !=, >, >=, <, <=, like.`,
      );
    },
  );

  it("rejects an empty operator object", () => {
    expect(() => pg({ Name: {} })).toThrow('Filter for column "Name" has no operator.');
  });

  it.each([
    ["an array", [1, 2]],
    ["undefined", undefined],
  ])("rejects %s as a value", (_name, value) => {
    expect(() => pg({ Name: value })).toThrow('Filter value for column "Name" must be a string, number, boolean');
  });

  it.each([
    ["like", 5],
    [">", true],
    [">", null],
    ["!=", [1]],
  ])("rejects a wrong operand type for %s", (operator, operand) => {
    expect(() => pg({ Name: { [operator]: operand } })).toThrow(`Filter operator "${operator}" for column "Name"`);
  });
});

describe("describeFilter", () => {
  it("shows a filter as JSON", () => {
    expect(describeFilter({ EnvironmentId: 42, Name: { like: "%x%" } })).toBe(
      `'{"EnvironmentId":42,"Name":{"like":"%x%"}}'`,
    );
  });
});
