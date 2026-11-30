import jestCommon from "./jest.common.mjs";

export default {
  ...jestCommon,
  testRegex: "unit.(test|spec).mts",
};
