// Filter cases that PostgreSQL and MySQL answer the same way, for filter.postgres.integration.test.mts and
// filter.mysql.integration.test.mts. Not a suite itself: neither Jest configuration matches this file name.

// The rows of filter_logs (id, env_id, name, parent) for an INSERT ... VALUES.
export const FILTER_LOG_ROWS = `
  (1, 42, 'AutoTest-abc123-one', NULL),
  (2, 42, 'autotest-ABC123-two', 1),
  (3, 7, 'Other', NULL),
  (4, 7, 'AutoTest-zzz999', 3)`;

type Ids = (filter: Record<string, unknown>) => Promise<unknown[]>;
type Case = [Record<string, unknown>, number[]];

// Defines the shared tests. ids(filter) returns the sorted ids of the rows of filter_logs that the filter selects.
// likeCases holds the LIKE cases, whose case sensitivity differs between the two.
export function sharedFilterTests(
  ids: Ids,
  getRows: (filter: Record<string, unknown>, limit?: number) => Promise<Record<string, unknown>[]>,
  likeCases: Case[],
) {
  test("a string and a number select the same rows on a bigint column", async () => {
    expect(await ids({ env_id: "42" })).toEqual([1, 2]);
    expect(await ids({ env_id: 42 })).toEqual([1, 2]);
    expect(await ids({ id: { ">": "2" } })).toEqual([3, 4]);
  });

  test.each<Case>([
    [{ id: { "!=": 1 } }, [2, 3, 4]],
    [{ id: { ">": 2 } }, [3, 4]],
    [{ id: { ">=": 2 } }, [2, 3, 4]],
    [{ id: { "<": 2 } }, [1]],
    [{ id: { "<=": 2 } }, [1, 2]],
    [{ id: { ">": 1, "<": 4 } }, [2, 3]],
    [{ parent: null }, [1, 3]],
    [{ parent: { "!=": null } }, [2, 4]],
    // As in SQL, != does not match NULL: rows 1 and 3 have no parent.
    [{ parent: { "!=": 1 } }, [4]],
    ...likeCases,
  ])("filter %j selects %j", async (filter, expected) => {
    expect(await ids(filter)).toEqual(expected);
  });

  test("a value cannot change the query", async () => {
    expect(await ids({ name: "x' OR '1'='1" })).toEqual([]);
    expect(await ids({ name: { like: "%' OR '1'='1" } })).toEqual([]);
  });

  test("an unknown operator is rejected before a query is sent", async () => {
    await expect(ids({ name: { ilike: "x" } })).rejects.toThrow('Unknown filter operator "ilike" for column "name"');
  });

  test("a limit returns at most that many matching rows", async () => {
    expect(await getRows({ env_id: 42 }, 1)).toHaveLength(1);
    expect(await getRows({ env_id: 42 }, 2)).toHaveLength(2);
    expect(await getRows({ env_id: 42 }, 5)).toHaveLength(2);
  });

  test("captured values keep the driver type: a bigint as a number", async () => {
    const [row] = await getRows({ name: "Other" });
    expect(row.id).toBe(3);
  });
}
