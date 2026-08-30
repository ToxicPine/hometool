# London GeoJSON viewer

A deliberately small TanStack Start app that displays an existing GeoJSON
`FeatureCollection`. It reads the file on the server; it does not ingest or
search property data.

## Setup and run

From this directory:

```sh
npm install
npm run dev -- /path/to/features.geojson
```

The command accepts exactly one file path and opens the app at
<http://localhost:3000>. Relative paths are resolved from the directory where
you invoked npm.

For the production server:

```sh
npm run build
npm start -- /path/to/features.geojson
```

Every feature must have a unique, non-empty string or finite numeric `id`; the
command exits before boot for missing, malformed, or duplicate IDs. The app then
parses the file server-side, sends polygon geometry and summary data with the
initial route, and serves clustered viewport points and selected-point metadata
on demand. Polygon and multipolygon features appear in the legend; points
deliberately do not.

## Checks

```sh
npm run format
npm run typecheck
npm test
npm run build
```
