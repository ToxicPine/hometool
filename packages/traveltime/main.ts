import type { CommandDescriptor } from "@hometool/cli/command";
import { runCli } from "@hometool/cli/main";
import { distanceMapCommand } from "./commands/distance_map.ts";
import { geocodeCommand, geocodeReverseCommand } from "./commands/geocoding.ts";
import {
  geohashCommand,
  geohashFastCommand,
  h3Command,
  h3FastCommand,
} from "./commands/grid.ts";
import { mapInfoCommand } from "./commands/map_info.ts";
import {
  postcodeDistrictsCommand,
  postcodesCommand,
  postcodeSectorsCommand,
} from "./commands/postcodes.ts";
import { routesCommand } from "./commands/routes.ts";
import { supportedLocationsCommand } from "./commands/supported_locations.ts";
import { timeFilterCommand } from "./commands/time_filter.ts";
import { timeFilterFastCommand } from "./commands/time_filter_fast.ts";
import { timeMapCommand } from "./commands/time_map.ts";
import { timeMapFastCommand } from "./commands/time_map_fast.ts";

export const commands = {
  "time-map": timeMapCommand,
  "time-map-fast": timeMapFastCommand,
  "distance-map": distanceMapCommand,
  "time-filter": timeFilterCommand,
  "time-filter-fast": timeFilterFastCommand,
  "routes": routesCommand,
  "postcodes": postcodesCommand,
  "postcode-districts": postcodeDistrictsCommand,
  "postcode-sectors": postcodeSectorsCommand,
  "h3": h3Command,
  "h3-fast": h3FastCommand,
  "geohash": geohashCommand,
  "geohash-fast": geohashFastCommand,
  "geocode": geocodeCommand,
  "geocode-reverse": geocodeReverseCommand,
  "map-info": mapInfoCommand,
  "supported-locations": supportedLocationsCommand,
} satisfies Record<string, CommandDescriptor>;

/**
 * Which OpenAPI operations (by operationId in schemas/traveltime.json) each
 * command reaches. The completeness test asserts every operation in the
 * specification appears here exactly once.
 */
export const operationCoverage: Record<
  keyof typeof commands,
  readonly string[]
> = {
  "time-map": ["timeMapGet", "timeMap"],
  "time-map-fast": ["timeMapFast"],
  "distance-map": ["distanceMap"],
  "time-filter": ["timeFilterGet", "timeFilter"],
  "time-filter-fast": ["timeFilterFast"],
  "routes": ["routesGet", "routes"],
  "postcodes": ["timeFilterPostcodes"],
  "postcode-districts": ["timeFilterPostcodeDistricts"],
  "postcode-sectors": ["timeFilterPostcodeSectors"],
  "h3": ["h3"],
  "h3-fast": ["h3Fast"],
  "geohash": ["geohash"],
  "geohash-fast": ["geohashFast"],
  "geocode": ["geocodingSearch"],
  "geocode-reverse": ["reverseGeocoding"],
  "map-info": ["mapInfo"],
  "supported-locations": ["supportedLocations"],
};

if (import.meta.main) {
  await runCli("traveltime", commands, () => Deno.env.toObject());
}
