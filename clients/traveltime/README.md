# TravelTime generated client

`generated/` holds the fetch client and Zod schemas produced by
[orval](https://orval.dev) from `../../schemas/traveltime.json`. Never edit
those files by hand; regenerate them instead:

```sh
npm install
npm run generate
```

The orval version is pinned exactly in `package.json`/`package-lock.json` so
regeneration is deterministic: the same schema and orval version always
produce the same output.

The generated code targets Deno as well as Node: `orval.config.ts` emits
`.ts` import specifiers, and the `// @ts-nocheck` banner keeps Deno's
stricter DOM-type checking out of generated implementation details (the
exported types remain fully visible to importers). The Deno workspace's
import map (root `deno.json`) resolves the client's extensionless
`./schemas` barrel import.

`packages/traveltime` is the CLI that consumes this client.
