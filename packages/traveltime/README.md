# traveltime

## Environment

- `TRAVELTIME_APP_ID` (required): TravelTime application ID.
- `TRAVELTIME_API_KEY` (required): TravelTime API key.
- `TRAVELTIME_API_URL` (optional): API base URL. Defaults to
  `https://api.traveltimeapp.com`.

## Usage

```sh
export TRAVELTIME_APP_ID=...
export TRAVELTIME_API_KEY=...
deno run --allow-env --allow-net --allow-read packages/traveltime/main.ts <command> [options] [arguments]
```

Run with `--help` to list commands, or `<command> --help` for command usage.
