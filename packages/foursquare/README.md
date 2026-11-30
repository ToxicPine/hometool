# foursquare

Build and query a local index of Foursquare OS Places.

## Usage

```sh
bun run packages/foursquare/main.ts <command> [options] [arguments]
```

Run with `--help` to list commands, or `<command> --help` for command usage.

Download a country dataset, then build the index:

```sh
bun run --env-file=.env \
  --allow-env --allow-ffi \
  packages/foursquare/main.ts download \
  --country GB dogfood-output/fsq-places-gb.parquet
bun run \
  packages/foursquare/main.ts build \
  --input dogfood-output/fsq-places-gb.parquet --country GB
```

## Environment

- `FOURSQUARE_PLACES_TOKEN` (required by `download`): Places catalog token.
- `FOURSQUARE_INDEX` (optional): index path; defaults to
  `$XDG_CACHE_HOME/hometool/foursquare.idx` or
  `$HOME/.cache/hometool/foursquare.idx`.
