# hometool

hometool is a collection of command-line tools for housing searches in London.
It can turn commute/travel requirements into candidate areas, filter for
low-noise neighbourhoods, find suitable homes inside those areas, and display
the resulting shortlist on a map.

`traveltime time-map` creates a GeoJSON polygon covering the area reachable
within a chosen time. `--from` shows where you can get to from a location;
`--to` shows where you could live and still reach it. Other TravelTime commands
check exact routes, distances and travel times.

`geojson-ops` combines results. `geojson-ops intersection` produces the
geographic area shared by every selected polygon, while `geojson-ops union`
produces the total area covered by any of them. `geojson-ops merge` combines map
files, and `geojson-ops within` keeps only property or place locations inside
selected polygons. `path.geojson#feature-id` selects one polygon from a file
containing several.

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

`crystalroof` checks a postcode, coordinate or property for crime, schools,
flood risk, broadband, planning and area statistics. It works for early area
comparisons or later checks on shortlisted homes.

A commute-first search can intersect reverse isochrones, then add homes and
nearby places. A neighbourhood-first search can compare places around several
centres before searching Rightmove. A market-first search can collect homes
across a broad area and later keep only those inside stricter travel-time areas.

The viewer opens any intermediate or finished map file without changing it:

```sh
cd packages/geojson-viewer
deno install
deno task dev /path/to/map.geojson
```

It shows polygon areas, clusters property and place locations, filters
categories, and displays details for a selected location. Its named controls
also make it easy to inspect and screenshot with `agent-browser`.

Every command describes its arguments with `--help`, for example
`deno run packages/traveltime/main.ts --help`.
