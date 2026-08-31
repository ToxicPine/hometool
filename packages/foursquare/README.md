# foursquare

## Environment

- `FOURSQUARE_INDEX` (optional): Index path. Defaults to
  `$XDG_CACHE_HOME/hometool/foursquare.idx`, falling back to
  `$HOME/.cache/hometool/foursquare.idx`.
- `FOURSQUARE_PLACES_TOKEN` (required by `download`): an FSQ OS Places catalog
  token from the Foursquare Places Portal.

## Usage

```sh
deno run --allow-env --allow-read --allow-write packages/foursquare/main.ts <command> [options] [arguments]
```

Run with `--help` to list commands, or `<command> --help` for command usage.

## Downloading FSQ OS Places

Query only the countries needed by the local index:

```sh
deno run --env-file=.env \
  --allow-env --allow-ffi --allow-read --allow-write \
  packages/foursquare/main.ts download \
  --country GB dogfood-output/fsq-places-gb.parquet
```

`download` uses the embedded DuckDB Node API to scan the Places Portal Iceberg
catalog with a country predicate and writes one intermediate Parquet file. It
does not call the paginated Places Search API, download Studio account assets,
or create metadata and manifest sidecars.

Build the local index from that file:

```sh
deno run --allow-env --allow-read --allow-write \
  packages/foursquare/main.ts build \
  --input dogfood-output/fsq-places-gb.parquet --country GB
```
