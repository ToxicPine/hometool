# spareroom

Search SpareRoom and manage saved searches, shortlists, threads, and messages.

## Usage

```sh
export SPAREROOM_SESSION_KEY=... SPAREROOM_SESSION_ID=...
deno run --allow-env --allow-net --allow-read --allow-write packages/spareroom/main.ts <command> [options] [arguments]
```

Run with `--help` to list commands, or `<command> --help` for command usage.

`search-map` covers each GeoJSON region with search boxes and retains listings
inside the region. Tune this with `--box-coverage` and `--max-boxes`; use
`--save-as` to store the boxes as one logical saved search.

## Environment

- `SPAREROOM_SESSION_KEY` and `SPAREROOM_SESSION_ID` (required): bare cookie
  values from the same signed-in session.
- `SPAREROOM_BASE_URL`, `SPAREROOM_API_URL`, and `SPAREROOM_USER_AGENT`
  optionally override the request endpoints and User-Agent.
