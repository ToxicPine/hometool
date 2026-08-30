# crystalroof

Command-line interface to the
[Crystal Roof Customer API](https://crystalroof.co.uk/products/api): area
statistics, crime, schools, transport, flood risk, planning applications and
more for UK locations. Built on the generated client in `clients/crystalroof`
(regenerate with `deno task --filter @hometool/crystalroof codegen`).

## Usage

```sh
export CRYSTALROOF_API_KEY=...   # required; DEMO works for the documented test area

deno run --allow-env --allow-net packages/crystalroof/main.ts <command> [options] [arguments]
```

Run without arguments (or with `--help`) for the command list, and
`<command> --help` for that command's options, arguments and environment.

Most commands take one `<location>` argument: a UK postcode (`"W6 0WW"` or
`w60ww`), coordinates as `<lat>,<long>` (`51.496105,-0.242921`), or a UPRN
(`uprn34134534`).

Examples:

```sh
crystalroof census tenure W60WW --area-type lsoa
crystalroof crime-nearby W60WW --radius 500 --month 2024-06 --counts-only
crystalroof schools 51.496105,-0.242921 --phase primary --ofsted outstanding -n 10
crystalroof planning W60WW --status pending --updated-within-days 365
crystalroof flood-risk uprn34134534 | jq .
```

The `census` command groups the API's 65 Census 2021 statistics methods into one
catalogue of datasets (`crystalroof census --help` lists them); every other API
method has its own command, so the CLI covers the entire API.

## Output

Successful JSON responses are checked against the OpenAPI response schema and
written to stdout as formatted JSON, ready for `jq` and friends. The one
exception is `planning-tile --format mvt`, which writes the binary Mapbox vector
tile verbatim. Diagnostics go to stderr.

## Environment

- `CRYSTALROOF_API_KEY` (required) — API key, sent as the `api_key` query
  parameter of every request.
- `CRYSTALROOF_API_URL` (optional) — base URL, defaults to
  `https://crystalroof.co.uk/customer-api`.

## Exit codes

- `0` — success.
- `1` — operational failure (network error, non-2xx API response).
- `2` — invalid command, arguments or environment.
- `130` — interrupted (SIGINT).

## Tests

```sh
deno test --allow-read packages/crystalroof
```

The suite covers argument and response validation, request construction and
authentication, output and error handling, and proves that every operation in
`schemas/crystalroof.json` is reachable through the CLI.
