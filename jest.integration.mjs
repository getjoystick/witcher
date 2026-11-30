import jestCommon from "./jest.common.mjs";

export default {
  ...jestCommon,
  testRegex: "integration.(test|spec).mts",
};
