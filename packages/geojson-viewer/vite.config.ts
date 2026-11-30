import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import deno from "@deno/vite-plugin";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig, type Plugin } from "vite";

/**
 * The Deno plugin's catch-all resolver asks Deno to resolve Vite-only
 * null-prefixed modules before its own virtual-module guard can run. Deno
 * correctly rejects their `virtual:` URL scheme, but those IDs belong to the
 * framework plugins later in Vite's pipeline. Decline them here while
 * preserving the Deno plugin's handling of every other specifier.
 */
function denoWithViteVirtualModuleCompat(): Plugin[] {
  return deno().map((plugin) => {
    if (plugin.name !== "deno" || typeof plugin.resolveId !== "function") {
      return plugin;
    }
    const resolveId = plugin.resolveId;
    const compatiblePlugin: Plugin = {
      ...plugin,
      resolveId(id, importer, options) {
        if (id.startsWith("\0")) return null;
        return resolveId.call(this, id, importer, options);
      },
    };
    return compatiblePlugin;
  });
}

export default defineConfig({
  server: { port: 3000 },
  plugins: [
    denoWithViteVirtualModuleCompat(),
    tanstackStart({
      router: { quoteStyle: "double", semicolons: true },
    }),
    nitro({ preset: "deno-server" }),
    viteReact(),
  ],
});
