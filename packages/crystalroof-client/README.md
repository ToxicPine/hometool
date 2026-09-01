# crystalroof-client

Query the internal data endpoints used by Crystal Roof's consumer website. This
is deliberately separate from `crystalroof-api`: the website returns aggregate
report models rather than the documented Customer API schemas.

## Authentication

The data endpoints require the `aws-waf-token` cookie and the User-Agent from
the same browser session. They did not send the site's Cognito ID token during
the recorded data flows, so this package does not request or store that token.

The local `packages/crystalroof-client/.env` is gitignored and contains the
current browser-derived values. When the session expires, open
`https://crystalroof.co.uk` in the Chromium profile, then replace:

- `CRYSTALROOF_CLIENT_AWS_WAF_TOKEN` with the bare `aws-waf-token` cookie.
- `CRYSTALROOF_CLIENT_USER_AGENT` with that browser's User-Agent.

Never commit either value.

## Usage

```sh
deno run --env-file=packages/crystalroof-client/.env \
  --allow-env --allow-net \
  packages/crystalroof-client/main.ts overview "W6 0WW"
```

Commands correspond to observed web flows:

- `overview`, `affluence`, `amenities`, `demographics`, `environment`, `noise`,
  `transport`, and `schools` fetch aggregate report sections.
- `crime` fetches rates and annual trends; `crime-nearby` fetches nearby
  incidents and map counts. Their default `--month latest` first discovers the
  latest month from the website report page.
- `geography` fetches the web geography record.
- `autosuggest` uses the website search endpoint.

These internal endpoints are not versioned as a public contract and may change
without notice. Each command validates known nested fields and the alignment of
the API's parallel arrays. Country-dependent omissions and null datasets are
modelled explicitly, while newly added fields are preserved.
