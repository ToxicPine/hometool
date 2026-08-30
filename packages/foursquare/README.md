# foursquare

## Environment

- `FOURSQUARE_INDEX` (optional): Index path. Defaults to
  `$XDG_CACHE_HOME/hometool/foursquare.idx`, falling back to
  `$HOME/.cache/hometool/foursquare.idx`.

## Usage

```sh
deno run --allow-env --allow-read --allow-write packages/foursquare/main.ts <command> [options] [arguments]
```

Run with `--help` to list commands, or `<command> --help` for command usage.
