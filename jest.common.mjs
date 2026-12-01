/** @type {import("ts-jest").JestConfigWithTsJest} */
export default {
  testEnvironment: "node",
  preset: "ts-jest/presets/default-esm", // or other ESM presets
  extensionsToTreatAsEsm: [".ts", ".mts"],
  moduleFileExtensions: ["ts", "mts", "js", "mjs", "json"],
  transform: {
    "^.+\\.mts$": [
      "ts-jest",
      {
        useESM: true,
      },
    ],
  },
  moduleNameMapper: {
    "^(\\.{1,2}/.*)\\.m?js$": "$1",
  },
};
