# rightmove

Search Rightmove, fetch listing details, and manage notes and saved perimeters.

## Usage

```sh
export RIGHTMOVE_SSO2=...
deno run --allow-env --allow-net --allow-read --allow-write packages/rightmove/main.ts <command> [options] [arguments]
```

Run with `--help` to list commands, or `<command> --help` for command usage.

For buy searches, `--dont-show auction` excludes auction properties in both
`search` and `search-map`, matching the website's "Don't show" filter.

## Environment

- `RIGHTMOVE_SSO2` (required): bare `sso2` cookie from a signed-in session.
- `RIGHTMOVE_BASE_URL`, `RIGHTMOVE_TYPEAHEAD_URL`, and `RIGHTMOVE_USER_AGENT`
  optionally override the request endpoints and User-Agent.
