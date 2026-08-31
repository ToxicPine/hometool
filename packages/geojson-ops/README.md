# geojson-ops

Merge, combine, and filter hometool GeoJSON files.

## Usage

```sh
deno run --allow-read --allow-write packages/geojson-ops/main.ts <command> [options] [arguments]
```

Run with `--help` to list commands, or `<command> --help` for command usage.

`within` filters tagged `point:<type>` and `region:<type>` features from its
input against repeatable `--region <path[#id]>` boundaries from any file.
`select` is non-spatial: `--region-id` selects regions only from its input, and
`--point-type` selects point types.
