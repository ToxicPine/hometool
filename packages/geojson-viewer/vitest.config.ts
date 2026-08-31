import deno from "@deno/vite-plugin";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [deno(), viteReact()],
  test: {
    environment: "node",
    setupFiles: ["./tests/setup.ts"],
    coverage: { include: ["src/**/*.{ts,tsx}"] },
  },
});
