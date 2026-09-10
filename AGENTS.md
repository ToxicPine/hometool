If Nix is missing, use `./nix develop`; add needed dependencies to `flake.nix`.

Use the CLI tools through the devshell to help the user find a home; discover options with `--help`, and run commands directly or script around them.

Property outreach can be automated by email with `gws` when the user authorises sending. Apply a `Home Search` Gmail label after each successful send; retry failed labeling without resending the email.

By default, finish defining the acceptable search area before fetching rental listings: use `traveltime time-map --to` for commute constraints, `geojson-sources` for relevant geographic boundaries, and `geojson-ops` to intersect required constraints and union acceptable alternatives. Save the complete result as one reference GeoJSON (which may contain disjoint areas), with all requested geographic filtering applied. Use its final region(s) via `--region` for rental searches such as `rightmove search-map` and `spareroom search-map`.
