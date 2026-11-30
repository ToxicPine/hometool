import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [viteReact()],
  test: {
    server: { deps: { inline: ["zod", "zod-geojson"] } },
    environment: "node",
    setupFiles: ["./tests/setup.ts"],
    coverage: { include: ["src/**/*.{ts,tsx}"] },
  },
});
