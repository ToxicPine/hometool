# TravelTime generated client

`generated/` holds the fetch client and Zod schemas produced by
[orval](https://orval.dev) from `../../schemas/traveltime.json`. Never edit
those files by hand; regenerate them instead:

```sh
deno task --filter @hometool/traveltime codegen
```

The task runs a pinned Orval version through Deno's npm compatibility layer,
then applies the narrow Deno `HeadersInit` compatibility fix in
`patch_orval_deno.ts`. The input schema, generator version, and dependency
tree in `deno.lock` are all checked in, so regeneration is deterministic.

The input schema includes a local correction to upstream version 1.3.0:
`ResponseTimeFilterGetLocation.properties` is an array, matching live GET
responses and the [GET documentation](https://docs.traveltime.com/api/reference/travel-time-distance-matrix#get-request).
Upstream commit `d1710344f4f297ba336e83e8ec9c93eab9037c6f` incorrectly
defines it as an object. Preserve this correction when refreshing the schema
until upstream fixes it.

`orval.config.ts` emits explicit `.ts` import specifiers and disables schema
barrel files, so the generated modules work directly in Deno. Runtime response
validation and non-success response handling remain enabled.

`packages/traveltime` is the CLI that consumes this client.
