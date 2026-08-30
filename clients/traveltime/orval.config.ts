import { defineConfig } from "orval";

export default defineConfig({
  travelTime: {
    input: {
      target: "../../schemas/traveltime.json",
    },
    output: {
      target: "./generated/client.ts",
      clean: true,
      tsconfig: {
        compilerOptions: {
          allowImportingTsExtensions: true,
        },
      },
      schemas: {
        path: "./generated/schemas",
        type: "zod",
      },
      indexFiles: false,
      client: "fetch",
      override: {
        fetch: {
          runtimeValidation: true,
          useRuntimeFetcher: true,
          forceSuccessResponse: true,
        },
      },
    },
  },
});
