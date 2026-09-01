# Crystal Roof Customer API generated client

Generated fetch client and zod parameter schemas for the
[Crystal Roof Customer API](https://crystalroof.co.uk/products/api), produced by
[orval](https://orval.dev) from `schemas/crystalroof.json`.

## Layout

- `orval.config.ts` — codegen configuration (hand-maintained).
- `fetch.ts` — custom fetch used by the generated code (hand-maintained). It
  joins the server-relative URLs the generated code produces onto a base URL and
  appends the `api_key` query parameter required by the schema's apiKey security
  scheme. Callers pass `baseUrl` and `apiKey` (plus any standard `RequestInit`
  fields such as `signal`) in the per-request options. It also validates
  successful JSON payloads with the generated response schema while leaving
  binary and error responses to the CLI's existing handling.
- `generated/` — **codegen output only. Do not edit by hand**; regenerate
  instead. `generated/client.ts` holds one URL builder and one operation
  function per OpenAPI operation; `generated/schemas/` holds zod schemas for
  operation parameters and documented JSON responses.

## Regenerating

From the repository root:

```sh
deno task --filter @hometool/crystalroof-api codegen
```

Regeneration is deterministic: orval is pinned to an exact version in the task
(and its dependency tree in `deno.lock`), the input is the checked-in
`schemas/crystalroof.json`, and the output carries no timestamps. Running the
task twice produces identical output, so a clean `git status` after regenerating
proves `generated/` is in sync with the schema.

The task then runs `patch_orval_client.ts` to make the generated request options
required and type them as `CrystalRoofRequestOptions`. Orval otherwise exposes
optional `RequestInit` even though this mutator requires `baseUrl` and `apiKey`.

Notes on the configuration:

- `tsconfig.compilerOptions.allowImportingTsExtensions` makes orval emit
  explicit `.ts` import specifiers, which Deno requires.
- `indexFiles: false` avoids extensionless directory imports of the schema
  barrel for the same reason.
- `clean: true` removes stale generated files when operations or schemas are
  renamed or deleted.
- `override.mutator` routes every generated operation through `fetch.ts`, which
  is where base URL joining and `api_key` authentication happen.
- `includeZodSchemaInArguments` and `fetch.runtimeValidation` pass each
  operation's generated response schema to that mutator.
