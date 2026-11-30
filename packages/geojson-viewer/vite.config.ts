import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";

export default defineConfig({
  server: { host: process.env.HOST ?? "127.0.0.1", port: 3000 },
  plugins: [
    tanstackStart({ router: { quoteStyle: "double", semicolons: true } }),
    nitro({ preset: "bun" }),
    viteReact(),
  ],
});
