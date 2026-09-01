# crystalroof-api

Query Crystal Roof for property, area, crime, planning, and nearby-place data.

## Usage

```sh
export CRYSTALROOF_API_KEY=...
deno run --allow-env --allow-net packages/crystalroof-api/main.ts <command> [options] [arguments]
```

Run with `--help` to list commands, or `<command> --help` for command usage.

## Environment

- `CRYSTALROOF_API_KEY` (required): API key; `DEMO` works for the documented
  test area.
- `CRYSTALROOF_API_URL` (optional): defaults to
  `https://crystalroof.co.uk/customer-api`.
