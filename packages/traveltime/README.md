# traveltime

Create travel-time maps and query routes, distances, locations, and postcodes.

## Usage

```sh
export TRAVELTIME_APP_ID=...
export TRAVELTIME_API_KEY=...
deno run --allow-env --allow-net --allow-read packages/traveltime/main.ts <command> [options] [arguments]
```

Run with `--help` to list commands, or `<command> --help` for command usage.

## Environment

- `TRAVELTIME_APP_ID` and `TRAVELTIME_API_KEY` (required): TravelTime
  credentials.
- `TRAVELTIME_API_URL` (optional): defaults to `https://api.traveltimeapp.com`.
