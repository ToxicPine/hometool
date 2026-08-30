# crystalroof

## Environment

- `CRYSTALROOF_API_KEY` (required): Crystal Roof API key. `DEMO` works for the
  documented test area.
- `CRYSTALROOF_API_URL` (optional): API base URL. Defaults to
  `https://crystalroof.co.uk/customer-api`.

## Usage

```sh
export CRYSTALROOF_API_KEY=...
deno run --allow-env --allow-net packages/crystalroof/main.ts <command> [options] [arguments]
```

Run with `--help` to list commands, or `<command> --help` for command usage.
