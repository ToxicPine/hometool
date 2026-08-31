# geojson-viewer

## Environment

No environment variables are required. `HOST` and `PORT` are passed through to
the server; the map binds to `127.0.0.1` unless `HOST` says otherwise, because
the point API serves every property in the input file.

## Usage

```sh
cd packages/geojson-viewer
deno install
deno task dev /path/to/features.geojson
```

For production:

```sh
deno task build
deno task start /path/to/features.geojson
```

The input must be a GeoJSON `FeatureCollection` whose features have unique,
non-empty string or finite numeric IDs.

## What the map shows

The viewer is a London map: its view, and every viewport the point API will
answer, are clipped to the Greater London bounding box in
`src/shared/london.ts`. Points outside it are read, counted and coloured like
any other, but no viewport can reach them.

Only `Point`, `MultiPoint`, `Polygon` and `MultiPolygon` are drawn. A feature of
any other geometry — a `LineString`, say — is counted and skipped. Each
coordinate of a `MultiPoint` becomes its own point, numbered
`<feature id>:point:<n>`.

## Checks

```sh
deno task test
deno task typecheck
deno task lint
deno task format
```

Vite runs under Deno and resolves the imports in `deno.json` through
`@deno/vite-plugin`. Vitest also runs under Deno; the root `deno test` command
excludes this package because its browser-facing tests use Vitest and jsdom.
