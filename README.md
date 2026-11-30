# hometool

hometool is a collection of command-line tools for housing searches in London.
It can turn commute/travel requirements into candidate areas, filter for
low-noise neighbourhoods, find suitable homes inside those areas, and display
the resulting shortlist on a map.

Enter the pinned development environment and install the workspace dependencies:

```sh
./nix develop
bun install --frozen-lockfile
bun run typecheck
bun run test
```

The shell provides Bun from unstable nixpkgs and bun2nix. `bun.lock` pins the
JavaScript dependencies; the install hook regenerates `bun.nix` for Nix builds.
Commit both files after changing dependencies. `nix build` builds the viewer,
runs the checks, and packages the CLIs and production viewer.

`traveltime time-map` creates a GeoJSON polygon covering the area reachable
within a chosen time. `--from` shows where you can get to from a location;
`--to` shows where you could live and still reach it. Other TravelTime commands
check exact routes, distances and travel times.

`geojson-sources postcodes` fetches pinned UK postcode polygons. A postcode area
such as HA becomes one dissolved feature; district selectors such as HA1 and HA2
remain separate features. `geojson-sources residential` creates one London
residential-land feature from OpenStreetMap.

`geojson-ops` combines results. `geojson-ops intersection` produces the
geographic area shared by every selected polygon, while `geojson-ops union`
produces the total area covered by any of them. `geojson-ops merge` combines map
files. `geojson-ops within` keeps selected point and region types from one map
when they are wholly inside the union of selected boundary regions; tagged
selectors such as `point:Property - Rightmove` and `region:TravelTime area` say
what to test. Its `--region path.geojson#feature-id` boundaries may come from
any file. `geojson-ops select` instead keeps `--region-id` features from its
single input and selected point types without applying a spatial test.

`rightmove search-map` searches one or more polygon areas using buy or rent,
price, bedroom, property-type and feature filters. Its output keeps the searched
areas and existing information, then adds the locations and summaries of
matching homes. Re-running it refreshes the Rightmove results. Other commands
provide full listing details, notes and saved search perimeters.

`spareroom search-map` searches selected map areas for room shares and adds
matching ads to the map. `spareroom search` also finds rooms wanted and buddy
ups, with filters for budget, availability and preferences. Other commands
manage saved searches and email alerts, shortlist ads, show full details and
message advertisers.

`foursquare within` searches a local Foursquare OS Places index for any selected
category of place or point of interest. To search within a travel distance of a
neighbourhood, first make an isochrone around its centre with TravelTime, then
search for places inside that polygon. The number, mix and spread of cafes,
pubs, shops, entertainment and other places can indicate how lively an area is
without checking every property against every venue. Foursquare can run before
or after Rightmove because both retain the existing contents.

`foursquare download` queries FSQ OS Places for selected countries and writes an
intermediate Parquet file for `foursquare build`; see
`packages/foursquare/README.md` for setup.

`crystalroof-api` uses Crystal Roof's documented Customer API to check a
postcode, coordinate or property for crime, schools, flood risk, broadband,
planning and area statistics. `crystalroof-client` instead uses the aggregate
data endpoints behind the consumer website with a browser-derived WAF session.

A commute-first search can intersect reverse isochrones, then add homes and
nearby places. A neighbourhood-first search can compare places around several
centres before searching Rightmove. A market-first search can collect homes
across a broad area and later keep only those inside stricter travel-time areas.

One useful way to work through a user's request is to start with the commute
constraints, use Rightmove to see where homes meeting the price and property
requirements actually occur, and then use the postcode polygons to identify the
districts or broader areas containing those results programmatically. Those
areas can become the targets for more focused searches and comparisons, with
nearby places and other local context added to build a better sense of each
area's overall character and broader amenities.

The viewer opens any intermediate or finished map file without changing it:

```sh
cd packages/geojson-viewer
bun install
bun run dev /path/to/map.geojson
```

It shows polygon areas, clusters property and place locations, filters
categories, and displays details for a selected location. Its named controls
also make it easy to inspect and screenshot with `agent-browser`.

Every command describes its arguments with `--help`, for example
`bun run packages/traveltime/main.ts --help`.

Successful data is written to stdout. Failures are written to stderr as one
newline-terminated JSON object while the process carries the non-zero exit code.
Every error contains `message`, with `details` only when there is useful
additional context. `retryAfter` is omitted when retrying is not advised, null
when retrying is appropriate but unscheduled, and an ISO-8601 timestamp when a
usable schedule is known. For example:

```json
{
  "message": "TravelTime API request failed (HTTP 429)",
  "retryAfter": "2026-09-01T12:01:00.000Z"
}
```
