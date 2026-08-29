import { z } from "zod";
import type {
  CommandDescriptor,
  CommandOptionDescriptor,
} from "@hometool/cli/command";
import * as client from "@crystalroof-client/generated/client.ts";
import type { CrystalRoofRequestOptions } from "@crystalroof-client/fetch.ts";
import { AmenitiesClosestEatingAndDrinkingEstablishmentsV1GetParams } from "@crystalroof-client/generated/schemas/amenitiesClosestEatingAndDrinkingEstablishmentsV1GetParams.zod.ts";
import { EducationClosestSchoolsV1GetParams } from "@crystalroof-client/generated/schemas/educationClosestSchoolsV1GetParams.zod.ts";
import { EnvironmentClosestGreenSpacesV1GetParams } from "@crystalroof-client/generated/schemas/environmentClosestGreenSpacesV1GetParams.zod.ts";
import { TransportClosestLondonTransportStationsV1GetParams } from "@crystalroof-client/generated/schemas/transportClosestLondonTransportStationsV1GetParams.zod.ts";
import {
  type ApiResponse,
  callAndEmit,
  environmentHelp,
  envSchema,
  locationArgumentHelp,
} from "../lib/api.ts";
import {
  enumValues,
  multiValue,
  rawOptions,
  singleValue,
} from "../lib/args.ts";
import { locationSchema } from "../lib/location.ts";

type ClosestOperation = (
  location: string,
  params?: Record<string, unknown>,
  options?: CrystalRoofRequestOptions,
) => Promise<ApiResponse>;

type LocationOnlyOperation = (
  location: string,
  options?: CrystalRoofRequestOptions,
) => Promise<ApiResponse>;

interface FilterSpec {
  /** Query parameter name in the API. */
  readonly param: string;
  readonly values: readonly string[];
  readonly description: string;
}

interface ClosestSpec {
  readonly description: string;
  readonly operation: unknown;
  readonly filters?: Readonly<Record<string, FilterSpec>>;
  readonly defaultLimit?: number;
  readonly optionAliases?: Readonly<Record<string, string>>;
  readonly notes?: string;
}

/**
 * Shared shape of the "closest …" API family: one location, optional
 * repeatable enum filters, and an optional result limit. Filter values are
 * validated against the enums of the generated zod schemas, so they always
 * match the OpenAPI document.
 */
function closestCommand(spec: ClosestSpec) {
  const filters = spec.filters ?? {};
  const optionNames = [
    ...Object.keys(filters),
    ...(spec.defaultLimit === undefined ? [] : ["limit"]),
  ];
  const argsSchema = z
    .object({
      options: rawOptions(optionNames),
      positionals: z.tuple([z.string()], {
        error: "expected exactly one <location> argument",
      }),
    })
    .transform(({ options, positionals }, ctx) => {
      const params: Record<string, unknown> = {};
      for (const [flag, filter] of Object.entries(filters)) {
        const values = multiValue(
          (options as Record<string, unknown[] | undefined>)[flag],
          flag,
          ctx,
        );
        if (values === undefined) {
          continue;
        }
        for (const value of values) {
          if (!filter.values.includes(value)) {
            ctx.addIssue({
              code: "custom",
              path: ["options", flag],
              message: `invalid value "${value}"; allowed: ${
                filter.values.join(", ")
              }`,
            });
          }
        }
        params[filter.param] = values;
      }
      if (spec.defaultLimit !== undefined) {
        const raw = singleValue(
          (options as Record<string, unknown[] | undefined>).limit,
          "limit",
          ctx,
        );
        if (raw !== undefined) {
          const limit = Number(raw);
          if (!Number.isInteger(limit) || limit < 0 || limit > 100) {
            ctx.addIssue({
              code: "custom",
              path: ["options", "limit"],
              message:
                "option --limit must be an integer between 0 and 100 (0 returns metadata only)",
            });
          } else {
            params.limit = limit;
          }
        }
      }
      return { location: positionals[0], params };
    })
    .pipe(z.object({
      location: locationSchema,
      params: z.record(z.string(), z.unknown()),
    }));

  const options: Record<string, CommandOptionDescriptor> = {};
  for (const [flag, filter] of Object.entries(filters)) {
    options[flag] = {
      value: "<value[,value]>",
      description: `${filter.description}: ${
        filter.values.join(", ")
      } (repeatable; default: all)`,
    };
  }
  if (spec.defaultLimit !== undefined) {
    options.limit = {
      value: "<count>",
      description:
        `Number of results, 0 to 100; 0 returns metadata only (default: ${spec.defaultLimit})`,
    };
  }

  return {
    description: spec.description,
    options,
    optionAliases: {
      ...(spec.defaultLimit === undefined ? {} : { n: "limit" }),
      ...spec.optionAliases,
    },
    help: `${locationArgumentHelp}
${spec.notes === undefined ? "" : `\n${spec.notes}\n`}
${environmentHelp}`,
    argsSchema,
    envSchema,
    async run(context) {
      const { location, params } = context.args;
      // Operations without any query parameter take (location, options).
      await callAndEmit(
        context,
        (requestInit) =>
          optionNames.length > 0
            ? (spec.operation as ClosestOperation)(
              location,
              params,
              requestInit,
            )
            : (spec.operation as LocationOnlyOperation)(location, requestInit),
      );
    },
  } satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
}

export const restaurants = closestCommand({
  description:
    "Closest eating and drinking establishments: cafes, restaurants, pubs, bars, takeaways",
  operation: client.amenitiesClosestEatingAndDrinkingEstablishmentsV1Get,
  filters: {
    "business-type": {
      param: "businessType",
      values: enumValues(
        AmenitiesClosestEatingAndDrinkingEstablishmentsV1GetParams.shape
          .businessType,
      ),
      description: "Establishment type",
    },
    rating: {
      param: "rating",
      values: enumValues(
        AmenitiesClosestEatingAndDrinkingEstablishmentsV1GetParams.shape.rating,
      ),
      description: "Food Standards Agency hygiene rating",
    },
  },
  defaultLimit: 5,
  optionAliases: { b: "business-type", r: "rating" },
});

export const groceries = closestCommand({
  description: "Closest supermarkets and convenience stores",
  operation: client.amenitiesClosestGroceryStoresV1Get,
  defaultLimit: 5,
});

export const schools = closestCommand({
  description: "Closest schools, filterable by phase, rating and funding",
  operation: client.educationClosestSchoolsV1Get,
  filters: {
    phase: {
      param: "educationPhase",
      values: enumValues(
        EducationClosestSchoolsV1GetParams.shape.educationPhase,
      ),
      description: "Education phase",
    },
    ofsted: {
      param: "ofstedRating",
      values: enumValues(EducationClosestSchoolsV1GetParams.shape.ofstedRating),
      description: "Overall rating derived from Ofsted category judgements",
    },
    funding: {
      param: "funding",
      values: enumValues(EducationClosestSchoolsV1GetParams.shape.funding),
      description: "Funding model",
    },
    gender: {
      param: "gender",
      values: enumValues(EducationClosestSchoolsV1GetParams.shape.gender),
      description: "Intake gender",
    },
  },
  defaultLimit: 5,
  optionAliases: { p: "phase", o: "ofsted", f: "funding", g: "gender" },
});

export const greenSpaces = closestCommand({
  description: "Closest green spaces: parks, playing fields, allotments, more",
  operation: client.environmentClosestGreenSpacesV1Get,
  filters: {
    type: {
      param: "type",
      values: enumValues(EnvironmentClosestGreenSpacesV1GetParams.shape.type),
      description: "Green space type",
    },
  },
  defaultLimit: 3,
  optionAliases: { t: "type" },
});

export const busStops = closestCommand({
  description: "Closest bus stops with walking distances",
  operation: client.transportClosestBusStopsV1Get,
  defaultLimit: 5,
});

export const railStations = closestCommand({
  description: "Closest National Rail stations with walking distances",
  operation: client.transportClosestRailStationsV1Get,
  defaultLimit: 5,
});

export const londonStations = closestCommand({
  description:
    "Closest London transport stations (tube, overground, DLR, tram, more)",
  operation: client.transportClosestLondonTransportStationsV1Get,
  filters: {
    mode: {
      param: "mode",
      values: enumValues(
        TransportClosestLondonTransportStationsV1GetParams.shape.mode,
      ),
      description: "Transport mode",
    },
  },
  defaultLimit: 5,
  optionAliases: { m: "mode" },
});

export const roads = closestCommand({
  description: "Closest roads by classification, with distances",
  operation: client.transportClosestRoadsV1Get,
});

export const noiseSources = closestCommand({
  description:
    "Distance to the closest sources of noise (roads, rail, airports, more)",
  operation: client.noiseClosestNoiseSourcesV1Get,
});
