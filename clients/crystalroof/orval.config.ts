import { defineConfig } from "orval";

export default defineConfig({
  crystalRoof: {
    input: {
      target: "../../schemas/crystalroof.json",
    },
    output: {
      target: "./generated/client.ts",
      schemas: {
        path: "./generated/schemas",
        type: "zod",
      },
      client: "fetch",
      override: {
        fetch: {
          runtimeValidation: true,
        },
      },
    },
  },
});
