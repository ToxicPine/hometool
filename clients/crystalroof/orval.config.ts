import { defineConfig } from "orval";

export default defineConfig({
  crystalRoof: {
    input: {
      target: "../../schemas/crystalroof.json",
    },
    output: {
      target: "./generated/client.ts",
      // Deno requires explicit file extensions on relative imports; this
      // makes orval emit `.ts` specifiers in the generated modules.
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
        },
        mutator: {
          path: "./fetch.ts",
          name: "crystalRoofFetch",
        },
      },
    },
  },
});
