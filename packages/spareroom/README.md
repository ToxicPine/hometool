# spareroom

## Environment

- `SPAREROOM_SESSION_KEY` (required): Bare value of the `session_key` cookie
  from a signed-in `spareroom.co.uk` browser session.
- `SPAREROOM_SESSION_ID` (required): Bare value of the `session_id` cookie from
  the same session.
- `SPAREROOM_BASE_URL` (optional): SpareRoom origin. Defaults to
  `https://www.spareroom.co.uk`.
- `SPAREROOM_API_URL` (optional): SpareRoom JSON API origin. Defaults to
  `https://iphoneapp.spareroom.co.uk`.
- `SPAREROOM_USER_AGENT` (optional): User-Agent header sent with requests.

## Usage

```sh
export SPAREROOM_SESSION_KEY=... SPAREROOM_SESSION_ID=...
deno run --allow-env --allow-net --allow-read --allow-write packages/spareroom/main.ts <command> [options] [arguments]
```

Run with `--help` to list commands, or `<command> --help` for command usage.

SpareRoom has no polygon search: `search-map` searches the bounding box around
each selected GeoJSON region and keeps only the listings that fall inside it, so
isochrones and other polygons work the same way they do with the rightmove
package. Location searches (`search`, `saved-search-create`) take a named area,
station or postcode plus an optional `--miles-from-max` radius instead.
