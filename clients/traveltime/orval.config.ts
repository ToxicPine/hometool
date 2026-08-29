import { defineConfig } from "orval";

export default defineConfig({
  travelTime: {
    input: {
      target: "../../schemas/traveltime.json",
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
