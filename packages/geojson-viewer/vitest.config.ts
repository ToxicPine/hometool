import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [viteReact()],
  test: {
    environment: "node",
    setupFiles: ["./tests/setup.ts"],
    coverage: { include: ["src/**/*.{ts,tsx}"] },
  },
});
