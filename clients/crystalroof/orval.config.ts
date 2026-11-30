import { defineConfig } from "orval";

export default defineConfig({
  crystalRoof: {
    input: {
      target: "../../schemas/crystalroof.json",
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
        includeZodSchemaInArguments: true,
        fetch: {
          runtimeValidation: true,
        },
        mutator: {
          path: "./fetch.ts",
          name: "crystalRoofFetch",
        },
      },
    },
  },
});
