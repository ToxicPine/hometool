# geojson-viewer

View hometool GeoJSON features on an interactive London map.

## Usage

```sh
cd packages/geojson-viewer
deno install
deno task dev /path/to/features.geojson
```

Build and run the production server with:

```sh
deno task build
deno task start /path/to/features.geojson
```

The input must be a GeoJSON `FeatureCollection` whose features have unique,
non-empty string or finite numeric IDs. The viewer draws `Point`, `MultiPoint`,
`Polygon`, and `MultiPolygon` features within Greater London.

Set `HOST` or `PORT` to change the server binding; `HOST` defaults to
`127.0.0.1` because the point API exposes the input file's property data.
