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
on demand. Polygon and multipolygon features appear in the legend by name;
individual points deliberately do not.

## Point types

A point feature may say what kind of thing it is with a `type` string in its
properties — `"Property"` from `rightmove search-map`, whatever a POI index
calls its kinds. The vocabulary is open: the viewer buckets and colours by the
label without interpreting it, so a new producer needs no change here.

Each type gets a colour generated from a stable hash of the label. Separate
parts of the hash select its hue, saturation and lightness within ranges chosen
to remain clear against the map. There is no finite palette to wrap around, and
deriving the colour from the label rather than from the file means re-running a
search, or merging in a second producer's points, never repaints the map. Points
with no `type` are drawn in a neutral dark grey.

The legend lists one row per kind of point on the map, untyped points included,
with its colour, its count, and a toggle. Hiding a kind removes it before the
points are clustered, so cluster counts keep matching what is on screen. A
cluster is drawn in its members' colour while they all share one, and in the
neutral colour once they do not, so zooming resolves a mixed cluster into
single-coloured ones and then into pins.

## Checks

```sh
npm run format
npm run typecheck
npm test
npm run build
```
