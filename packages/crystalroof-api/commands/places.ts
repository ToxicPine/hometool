import { z } from "zod";
import type {
  CommandDescriptor,
  CommandOptionDescriptor,
} from "@hometool/cli/command";
import * as client from "@hometool/crystalroof-api-client/generated/client.ts";
import { AmenitiesClosestEatingAndDrinkingEstablishmentsV1GetParams } from "@hometool/crystalroof-api-client/generated/schemas/amenitiesClosestEatingAndDrinkingEstablishmentsV1GetParams.zod.ts";
import { AmenitiesClosestGroceryStoresV1GetParams } from "@hometool/crystalroof-api-client/generated/schemas/amenitiesClosestGroceryStoresV1GetParams.zod.ts";
import { EducationClosestSchoolsV1GetParams } from "@hometool/crystalroof-api-client/generated/schemas/educationClosestSchoolsV1GetParams.zod.ts";
import { EnvironmentClosestGreenSpacesV1GetParams } from "@hometool/crystalroof-api-client/generated/schemas/environmentClosestGreenSpacesV1GetParams.zod.ts";
import { TransportClosestLondonTransportStationsV1GetParams } from "@hometool/crystalroof-api-client/generated/schemas/transportClosestLondonTransportStationsV1GetParams.zod.ts";
import {
  callAndEmit,
  type GeneratedOperation,
  locationArgumentHelp,
  type QueryParams,
} from "../lib/api.ts";
import { environmentHelp, envSchema, exitCodesHelp } from "../lib/env.ts";
import { locationCommand } from "../lib/command.ts";
import {
  generatedEnumListOption,
  generatedEnumValues,
  givenParams,
  locationPositional,
  rangedIntegerOption,
} from "../lib/options.ts";

interface FilterSpec {
  /** Query parameter name in the API. */
  readonly param: string;
  readonly aliases?: readonly string[];
  readonly values: readonly string[];
  readonly description: string;
}

interface ClosestSpec<Params extends QueryParams> {
  readonly description: string;
  readonly operation: GeneratedOperation<Params>;
  readonly filters?: Readonly<Record<string, FilterSpec>>;
  readonly defaultLimit?: number;
}

const LIMIT_RANGE = { min: 0, max: 100 };

/**
 * Shared shape of the "closest …" API family: one location, optional
 * repeatable enum filters, and an optional result limit. Filter values are
 * validated against the enums of the generated zod schemas, so they always
 * match the OpenAPI document. Methods that take nothing but the location are
 * plain `locationCommand`s instead.
 */
function closestCommand<Params extends QueryParams>(spec: ClosestSpec<Params>) {
  const filters = spec.filters ?? {};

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
      description: `${filter.description}: ${filter.values.join(
        ", ",
      )} (repeatable; default: all)`,
    };
  }
  if (spec.defaultLimit !== undefined) {
    optionSchemas.limit = rangedIntegerOption("limit", LIMIT_RANGE);
    optionDescriptors.limit = {
      aliases: ["n"],
      value: "<count>",
      description: `Number of results, ${LIMIT_RANGE.min} to ${LIMIT_RANGE.max}; 0 returns metadata only (default: ${spec.defaultLimit})`,
    };
  }

  const argsSchema = z
    .object({
      options: z.strictObject(optionSchemas),
      positionals: locationPositional,
    })
    .transform(({ options, positionals }) => {
      const params: QueryParams = { limit: options.limit };
      for (const [flag, filter] of Object.entries(filters)) {
        params[filter.param] = options[flag];
      }
      return { location: positionals[0], params };
    });

  return {
    description: spec.description,
    options: optionDescriptors,
    help: `${locationArgumentHelp}

${environmentHelp}

${exitCodesHelp}`,
    argsSchema,
    envSchema,
    async run(context) {
      const { location, params } = context.args;
      return await callAndEmit(context, (requestInit) =>
        spec.operation(location, givenParams(params), requestInit),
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
      values: generatedEnumValues(
        AmenitiesClosestEatingAndDrinkingEstablishmentsV1GetParams.shape
          .businessType,
      ),
      description: "Establishment type",
    },
    rating: {
      aliases: ["r"],
      param: "rating",
      values: generatedEnumValues(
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
  filters: {
    "business-type": {
      aliases: ["b"],
      param: "businessType",
      values: generatedEnumValues(
        AmenitiesClosestGroceryStoresV1GetParams.shape.businessType,
      ),
      description: "Store type",
    },
    rating: {
      aliases: ["r"],
      param: "rating",
      values: generatedEnumValues(
        AmenitiesClosestGroceryStoresV1GetParams.shape.rating,
      ),
      description: "Food Standards Agency hygiene rating",
    },
  },
  defaultLimit: 5,
});

export const schools = closestCommand({
  description: "Closest schools, filterable by phase, rating and funding",
  operation: client.educationClosestSchoolsV1Get,
  filters: {
    phase: {
      aliases: ["p"],
      param: "educationPhase",
      values: generatedEnumValues(
        EducationClosestSchoolsV1GetParams.shape.educationPhase,
      ),
      description: "Education phase",
    },
    ofsted: {
      aliases: ["o"],
      param: "ofstedRating",
      values: generatedEnumValues(
        EducationClosestSchoolsV1GetParams.shape.ofstedRating,
      ),
      description: "Overall rating derived from Ofsted category judgements",
    },
    funding: {
      aliases: ["f"],
      param: "funding",
      values: generatedEnumValues(
        EducationClosestSchoolsV1GetParams.shape.funding,
      ),
      description: "Funding model",
    },
    gender: {
      aliases: ["g"],
      param: "gender",
      values: generatedEnumValues(
        EducationClosestSchoolsV1GetParams.shape.gender,
      ),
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
      values: generatedEnumValues(
        EnvironmentClosestGreenSpacesV1GetParams.shape.type,
      ),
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
      values: generatedEnumValues(
        TransportClosestLondonTransportStationsV1GetParams.shape.mode,
      ),
      description: "Transport mode",
    },
  },
  defaultLimit: 5,
});

export const roads = locationCommand(
  "Closest roads by classification, with distances",
  client.transportClosestRoadsV1Get,
);

export const noiseSources = locationCommand(
  "Distance to the closest sources of noise (roads, rail, airports, more)",
  client.noiseClosestNoiseSourcesV1Get,
);
