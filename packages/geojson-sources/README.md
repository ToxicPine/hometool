# geojson-sources

Fetch GeoJSON postcode and residential-land polygons for other hometool
commands.

## Usage

```sh
bun run packages/geojson-sources/main.ts <command> [options] [arguments]
```

Run with `--help` to list commands, or `<command> --help` for command usage.

Fetch one dissolved postcode area or separate postcode districts:

```sh
bun run packages/geojson-sources/main.ts \
  postcodes --postcode HA ha.geojson
bun run packages/geojson-sources/main.ts \
  postcodes --postcode HA1 --postcode HA2 harrow.geojson
```

Fetch London residential land as one dissolved feature:

```sh
bun run \
  packages/geojson-sources/main.ts residential \
  --city London london-residential.geojson
```

`postcodes` does not provide full-postcode or sector boundaries.

## Environment

- `OVERPASS_API_URL` (optional, `residential` only): defaults to
  `https://overpass-api.de/api/interpreter`.
