# geojson-viewer

## Environment

No environment variables are required. `HOST` and `PORT` are passed through to
the server; the map binds to `127.0.0.1` unless `HOST` says otherwise, because
the point API serves every property in the input file.

## Usage

```sh
cd packages/geojson-viewer
npm install
npm run dev -- /path/to/features.geojson
```

For production:

```sh
npm run build
npm start -- /path/to/features.geojson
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

None of that is silent: the legend's footer names the input file and accounts
for the whole of it, out-of-bounds and undrawable features included.

## Checks

```sh
npm test
npm run typecheck
npm run lint
npm run format
```

`npm run format` runs `deno fmt --no-config`: the repository's root `deno.json`
excludes this package from its `fmt`, `lint` and `test` tasks, so the tooling
here is npm's.
