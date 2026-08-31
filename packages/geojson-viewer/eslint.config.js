import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

// The rest of the repo is linted by `deno lint`, which the root config excludes
// this package from. The rules that earn their keep here are the ones Deno has
// no equivalent for: the hooks rules.
export default tseslint.config(
  {
    ignores: [
      ".output/",
      ".nitro/",
      ".tanstack/",
      "src/routeTree.gen.ts",
    ],
  },
  tseslint.configs.recommended,
  reactHooks.configs["recommended-latest"],
);
