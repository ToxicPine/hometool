# rightmove

## Environment

- `RIGHTMOVE_SSO2` (required): Bare value of the `sso2` cookie from a signed-in
  `rightmove.co.uk` browser session.
- `RIGHTMOVE_BASE_URL` (optional): Rightmove origin. Defaults to
  `https://www.rightmove.co.uk`.
- `RIGHTMOVE_TYPEAHEAD_URL` (optional): Location lookup origin. Defaults to
  `https://los.rightmove.co.uk`.
- `RIGHTMOVE_USER_AGENT` (optional): User-Agent header sent with requests.

## Usage

```sh
export RIGHTMOVE_SSO2=...
deno run --allow-env --allow-net --allow-read --allow-write packages/rightmove/main.ts <command> [options] [arguments]
```

Run with `--help` to list commands, or `<command> --help` for command usage.
