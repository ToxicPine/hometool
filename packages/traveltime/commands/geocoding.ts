import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import {
  geocodingSearch,
  reverseGeocoding,
} from "@traveltime-client/generated/client.ts";
import {
  GeocodingSearchParams,
  geocodingSearchParamsLimitMax,
} from "@traveltime-client/generated/schemas/geocodingSearchParams.zod.ts";
import { ENV_HELP, envSchema, EXIT_CODES_HELP } from "../lib/env.ts";
import { apiFetch, callApi, validateRequest } from "../lib/http.ts";
import { withFeatureIds } from "../lib/geojson.ts";
import { writeJson } from "@hometool/misc/encoding";
import {
  boundsValue,
  coordsValue,
  flagOption,
  rangedIntegerOption,
  repeatableOption,
  stringOption,
} from "../lib/options.ts";

const MIN_LIMIT = 1;

const geocodeArgsSchema = z
  .object({
    options: z.strictObject({
      country: repeatableOption("country"),
      limit: rangedIntegerOption("limit", {
        min: MIN_LIMIT,
        max: geocodingSearchParamsLimitMax,
      }),
      bounds: stringOption("bounds").pipe(boundsValue.optional()),
      "add-postcode": flagOption("add-postcode"),
      "format-name": flagOption("format-name"),
      "exclude-country": flagOption("exclude-country"),
    }),
    positionals: z.tuple(
      [z.string({ error: "expected exactly one <query> argument" })],
      { error: "expected exactly one <query> argument" },
    ),
  })
  .transform(({ options, positionals }) => ({
    query: positionals[0],
    countries: options.country,
    limit: options.limit,
    bounds: options.bounds,
    addPostcode: options["add-postcode"] ?? false,
    formatName: options["format-name"] ?? false,
    excludeCountry: options["exclude-country"] ?? false,
  }));

export const geocodeCommand = {
  description:
    "Find coordinates for an address or place name (geocoding/search)",
  options: {
    country: {
      aliases: ["c"],
      value: "<code>",
      description:
        "Restrict results to a country (ISO 3166-1 alpha-2/alpha-3); repeatable",
    },
    limit: {
      aliases: ["n"],
      value: "<count>",
      description:
        `Maximum number of results (${MIN_LIMIT} to ${geocodingSearchParamsLimitMax})`,
    },
    bounds: {
      value: "<box>",
      description: "Bounding box as <min-lat>,<min-lng>,<max-lat>,<max-lng>",
    },
    "add-postcode": {
      description:
        "Force postcodes in results (Switzerland only, with --country CH)",
    },
    "format-name": {
      description:
        "Format the name field as a human-readable address (experimental)",
    },
    "exclude-country": {
      description: "Omit the country from formatted names (with --format-name)",
    },
  },
  help: `Arguments:
  <query>   Address, postcode or venue to look up

Returns a GeoJSON FeatureCollection of matching places (GET
/v4/geocoding/search), so the output pipes directly into GeoJSON tooling.

Examples:
  traveltime geocode "Parliament Square, London"
  traveltime geocode "Main Street" --country US --limit 5
  traveltime geocode Bern --country CH --add-postcode

${ENV_HELP}

${EXIT_CODES_HELP}`,
  argsSchema: geocodeArgsSchema,
  envSchema,
  async run({ args, env, signal, stdout }) {
    const fetchFn = apiFetch(env, signal);
    const params = validateRequest(GeocodingSearchParams, {
      query: args.query,
      ...(args.countries.length > 0
        ? { "within.country": args.countries }
        : {}),
      ...(args.limit !== undefined ? { limit: args.limit } : {}),
      ...(args.bounds !== undefined ? { bounds: args.bounds } : {}),
      ...(args.addPostcode ? { "force.add.postcode": true } : {}),
      ...(args.formatName ? { "format.name": true } : {}),
      ...(args.excludeCountry ? { "format.exclude.country": true } : {}),
    });
    await writeJson(
      stdout,
      withFeatureIds(
        await callApi(() => geocodingSearch(params, { signal }, fetchFn)),
      ),
    );
    return 0;
  },
} satisfies CommandDescriptor<typeof geocodeArgsSchema, typeof envSchema>;

const reverseArgsSchema = z
  .object({
    options: z.strictObject({}),
    positionals: z.tuple(
      [coordsValue],
      { error: "expected exactly one <lat,lng> argument" },
    ),
  })
  .transform(({ positionals }) => ({ coords: positionals[0] }));

export const geocodeReverseCommand = {
  description: "Find the address at coordinates (geocoding/reverse)",
  options: {},
  help: `Arguments:
  <lat,lng>   Coordinates to look up

Returns a GeoJSON FeatureCollection describing the closest address (GET
/v4/geocoding/reverse).

Example:
  traveltime geocode-reverse 51.507,-0.128

${ENV_HELP}

${EXIT_CODES_HELP}`,
  argsSchema: reverseArgsSchema,
  envSchema,
  async run({ args, env, signal, stdout }) {
    const fetchFn = apiFetch(env, signal);
    await writeJson(
      stdout,
      withFeatureIds(
        await callApi(() =>
          reverseGeocoding(
            { lat: args.coords.lat, lng: args.coords.lng },
            { signal },
            fetchFn,
          )
        ),
      ),
    );
    return 0;
  },
} satisfies CommandDescriptor<typeof reverseArgsSchema, typeof envSchema>;
