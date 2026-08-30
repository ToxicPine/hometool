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
  generatedEnumListOption,
  locationPositional,
  rangedIntegerOption,
} from "../lib/options.ts";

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
  readonly aliases?: readonly string[];
  readonly values: readonly string[];
  readonly description: string;
}

interface ClosestSpec {
  readonly description: string;
  readonly operation: unknown;
  readonly filters?: Readonly<Record<string, FilterSpec>>;
  readonly defaultLimit?: number;
  readonly notes?: string;
}

const LIMIT_RANGE = { min: 0, max: 100 };

/**
 * Shared shape of the "closest …" API family: one location, optional
 * repeatable enum filters, and an optional result limit. Filter values are
 * validated against the enums of the generated zod schemas, so they always
 * match the OpenAPI document. A spec with neither filters nor a limit maps
 * to a generated operation that takes (location, options) only.
 */
function closestCommand(spec: ClosestSpec) {
  const filters = spec.filters ?? {};
  const takesParams = Object.keys(filters).length > 0 ||
    spec.defaultLimit !== undefined;

  const optionSchemas: Record<
    string,
    z.ZodType<string[] | number | undefined, unknown[] | undefined>
  > = {};
  const optionDescriptors: Record<string, CommandOptionDescriptor> = {};
  for (const [flag, filter] of Object.entries(filters)) {
    optionSchemas[flag] = generatedEnumListOption(flag, filter.values);
    optionDescriptors[flag] = {
      ...(filter.aliases === undefined ? {} : { aliases: filter.aliases }),
      value: "<value[,value]>",
      description: `${filter.description}: ${
        filter.values.join(", ")
      } (repeatable; default: all)`,
    };
  }
  if (spec.defaultLimit !== undefined) {
    optionSchemas.limit = rangedIntegerOption("limit", LIMIT_RANGE);
    optionDescriptors.limit = {
      aliases: ["n"],
      value: "<count>",
      description:
        `Number of results, ${LIMIT_RANGE.min} to ${LIMIT_RANGE.max}; 0 returns metadata only (default: ${spec.defaultLimit})`,
    };
  }

  const argsSchema = z
    .object({
      options: z.strictObject(optionSchemas),
      positionals: locationPositional,
    })
    .transform(({ options, positionals }) => {
      const params: Record<string, unknown> = {};
      for (const [flag, filter] of Object.entries(filters)) {
        if (options[flag] !== undefined) {
          params[filter.param] = options[flag];
        }
      }
      if (options.limit !== undefined) {
        params.limit = options.limit;
      }
      return { location: positionals[0], params };
    });

  return {
    description: spec.description,
    options: optionDescriptors,
    help: `${locationArgumentHelp}
${spec.notes === undefined ? "" : `\n${spec.notes}\n`}
${environmentHelp}`,
    argsSchema,
    envSchema,
    async run(context) {
      const { location, params } = context.args;
      return await callAndEmit(
        context,
        (requestInit) =>
          takesParams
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
      aliases: ["b"],
      param: "businessType",
      values: enumValues(
        AmenitiesClosestEatingAndDrinkingEstablishmentsV1GetParams.shape
          .businessType,
      ),
      description: "Establishment type",
    },
    rating: {
      aliases: ["r"],
      param: "rating",
      values: enumValues(
        AmenitiesClosestEatingAndDrinkingEstablishmentsV1GetParams.shape.rating,
      ),
      description: "Food Standards Agency hygiene rating",
    },
  },
  defaultLimit: 5,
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
      aliases: ["p"],
      param: "educationPhase",
      values: enumValues(
        EducationClosestSchoolsV1GetParams.shape.educationPhase,
      ),
      description: "Education phase",
    },
    ofsted: {
      aliases: ["o"],
      param: "ofstedRating",
      values: enumValues(EducationClosestSchoolsV1GetParams.shape.ofstedRating),
      description: "Overall rating derived from Ofsted category judgements",
    },
    funding: {
      aliases: ["f"],
      param: "funding",
      values: enumValues(EducationClosestSchoolsV1GetParams.shape.funding),
      description: "Funding model",
    },
    gender: {
      aliases: ["g"],
      param: "gender",
      values: enumValues(EducationClosestSchoolsV1GetParams.shape.gender),
      description: "Intake gender",
    },
  },
  defaultLimit: 5,
});

export const greenSpaces = closestCommand({
  description: "Closest green spaces: parks, playing fields, allotments, more",
  operation: client.environmentClosestGreenSpacesV1Get,
  filters: {
    type: {
      aliases: ["t"],
      param: "type",
      values: enumValues(EnvironmentClosestGreenSpacesV1GetParams.shape.type),
      description: "Green space type",
    },
  },
  defaultLimit: 3,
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
      aliases: ["m"],
      param: "mode",
      values: enumValues(
        TransportClosestLondonTransportStationsV1GetParams.shape.mode,
      ),
      description: "Transport mode",
    },
  },
  defaultLimit: 5,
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
