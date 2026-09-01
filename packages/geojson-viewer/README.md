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

## Optional CrystalRoof map views

The viewer also accepts the same four browser-session variables as
`crystalroof-client`. When all four are present and valid, a separate map-view
control opens one native three-tier list: CrystalRoof category, dataset, and
layer. It mirrors CrystalRoof's affluence, crime, demographics, environment,
noise, and public-transport choices (including religion, age band, crime type,
pollutant, and flood source). The token and User-Agent stay on the server; the
browser loads the tiles through the viewer's same-origin proxy.

```sh
deno task --env-file=../crystalroof-client/.env dev /path/to/features.geojson
```

In a CrystalRoof view, the enabled areas in the legend are cut out of a
checkerboard mask and retain even, inward-facing boundaries that alternate
between 75%-opaque white and their legend color. The thematic raster is
translucent enough to retain the base map's roads and geography, while
CrystalRoof's separate places layer keeps road and place names fully legible
above the colors, boundaries, and checkerboard mask. Choosing `Normal` restores
the existing OpenStreetMap view and solid, translucent areas.
