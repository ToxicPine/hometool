import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import * as client from "@crystalroof-api-client/generated/client.ts";
import {
  PlanningApplicationsClosestV1GetParams,
  planningApplicationsClosestV1GetParamsUpdatedWithinDaysMax,
  planningApplicationsClosestV1GetParamsUpdatedWithinDaysMin,
} from "@crystalroof-api-client/generated/schemas/planningApplicationsClosestV1GetParams.zod.ts";
import { PlanningApplicationsInTileV1GetParams } from "@crystalroof-api-client/generated/schemas/planningApplicationsInTileV1GetParams.zod.ts";
import { callAndEmit, locationArgumentHelp } from "../lib/api.ts";
import { environmentHelp, envSchema, exitCodesHelp } from "../lib/env.ts";
import {
  flagOption,
  generatedEnumListOption,
  generatedEnumOption,
  generatedEnumValues,
  givenParams,
  locationPositional,
  rangedIntegerOption,
} from "../lib/options.ts";

const statuses = generatedEnumValues(
  PlanningApplicationsClosestV1GetParams.shape.status,
);
const types = generatedEnumValues(
  PlanningApplicationsClosestV1GetParams.shape.type,
);
const epsgValues = generatedEnumValues(
  PlanningApplicationsInTileV1GetParams.shape.epsg,
);
const tileSizes = generatedEnumValues(
  PlanningApplicationsInTileV1GetParams.shape.tile_size,
);
const formats = generatedEnumValues(
  PlanningApplicationsInTileV1GetParams.shape.format,
);

const UPDATED_WITHIN_DAYS = {
  min: planningApplicationsClosestV1GetParamsUpdatedWithinDaysMin,
  max: planningApplicationsClosestV1GetParamsUpdatedWithinDaysMax,
};

const statusOptionDescriptor = {
  aliases: ["s"],
  value: "<status[,status]>",
  description: `Application status: ${
    statuses.join(", ")
  } (repeatable; default: all)`,
};

const typeOptionDescriptor = {
  aliases: ["t"],
  value: "<type[,type]>",
  description: `Application type: ${
    types.join(", ")
  } (repeatable; default: all)`,
};

const updatedWithinDaysOptionDescriptor = {
  value: "<days>",
  description:
    `Only applications updated within this many days, ${UPDATED_WITHIN_DAYS.min} to ${UPDATED_WITHIN_DAYS.max} (default: 3650)`,
};

const planningArgsSchema = z
  .object({
    options: z.strictObject({
      status: generatedEnumListOption("status", statuses),
      type: generatedEnumListOption("type", types),
      "updated-within-days": rangedIntegerOption(
        "updated-within-days",
        UPDATED_WITHIN_DAYS,
      ),
      documents: flagOption("documents"),
      limit: rangedIntegerOption("limit", { min: 0, max: 100 }),
    }),
    positionals: locationPositional,
  })
  .transform(({ options, positionals }) => ({
    location: positionals[0],
    status: options.status,
    type: options.type,
    updatedWithinDays: options["updated-within-days"],
    documents: options.documents ?? false,
    limit: options.limit,
  }));

export const planning = {
  description:
    "Closest planning applications, filterable by status, type and age",
  options: {
    status: statusOptionDescriptor,
    type: typeOptionDescriptor,
    "updated-within-days": updatedWithinDaysOptionDescriptor,
    documents: {
      value: "[true|false]",
      description: "Include application documents in the response",
    },
    limit: {
      aliases: ["n"],
      value: "<count>",
      description:
        "Number of results, 0 to 100; 0 returns metadata only (default: 5)",
    },
  },
  help: `${locationArgumentHelp}

${environmentHelp}

${exitCodesHelp}`,
  argsSchema: planningArgsSchema,
  envSchema,
  async run(context) {
    const args = context.args;
    return await callAndEmit(
      context,
      (options) =>
        client.planningApplicationsClosestV1Get(
          args.location,
          givenParams({
            status: args.status,
            type: args.type,
            updated_within_days: args.updatedWithinDays,
            documents: args.documents,
            limit: args.limit,
          }),
          options,
        ),
    );
  },
} satisfies CommandDescriptor<typeof planningArgsSchema, typeof envSchema>;

const planningDetailsArgsSchema = z.object({
  options: z.strictObject({}),
  positionals: z.tuple([
    z.string().regex(/^[A-Za-z0-9_-]+$/, {
      error:
        "expected a planning application id as returned by the planning command, e.g. 412d4ea97ea12574b24706899f257ebc",
    }),
  ], { error: "expected exactly one <application-id> argument" }),
}).transform(({ positionals }) => ({ id: positionals[0] }));

export const planningDetails = {
  description:
    "Detailed information about one planning application, including documents",
  options: {},
  help: `Arguments:
  <application-id>  Planning application id, as found in the "id" field of
                    the planning command's results

${environmentHelp}

${exitCodesHelp}`,
  argsSchema: planningDetailsArgsSchema,
  envSchema,
  async run(context) {
    return await callAndEmit(
      context,
      (options) =>
        client.planningApplicationsByIdV1Get(context.args.id, options),
    );
  },
} satisfies CommandDescriptor<
  typeof planningDetailsArgsSchema,
  typeof envSchema
>;

/** A slippy-map tile coordinate; the zoom-dependent bound comes later. */
const tileCoordinate = z.string().transform((raw, ctx) => {
  // Plain decimal digits only: Number("") is 0, and hex or exponent forms
  // would quietly request a different tile than the user typed.
  const value = /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isInteger(value) || value < 0) {
    ctx.addIssue({
      code: "custom",
      message: `tile coordinate "${raw}" must be a non-negative integer`,
    });
    return z.NEVER;
  }
  return value;
});

// The OpenAPI document states these on the {z} path parameter, which the
// generator turns into no constant of its own.
const ZOOM = { min: 13, max: 20 };

const zoomLevel = tileCoordinate.refine(
  (zoom) => zoom >= ZOOM.min && zoom <= ZOOM.max,
  { error: `zoom must be between ${ZOOM.min} and ${ZOOM.max}` },
);

const planningTileArgsSchema = z
  .object({
    options: z.strictObject({
      epsg: generatedEnumOption("epsg", epsgValues),
      "tile-size": generatedEnumOption("tile-size", tileSizes),
      format: generatedEnumOption("format", formats),
      "updated-within-days": rangedIntegerOption(
        "updated-within-days",
        UPDATED_WITHIN_DAYS,
      ),
      status: generatedEnumListOption("status", statuses),
      type: generatedEnumListOption("type", types),
      limit: rangedIntegerOption("limit", {
        min: 0,
        max: 2000,
        multipleOf: 10,
      }),
    }),
    positionals: z.tuple([zoomLevel, tileCoordinate, tileCoordinate], {
      error: "expected exactly three arguments: <zoom> <x> <y>",
    }),
  })
  .transform(({ options, positionals }, ctx) => {
    const [zoom, x, y] = positionals;
    // A slippy-map tile grid at zoom z is 2^z tiles wide and tall.
    const gridSize = 2 ** zoom;
    const offGrid = ([["x", x], ["y", y]] as const).filter(
      ([, value]) => value >= gridSize,
    );
    for (const [axis, value] of offGrid) {
      ctx.addIssue({
        code: "custom",
        path: [axis],
        message:
          `tile ${axis}=${value} does not exist at zoom ${zoom} (valid range: 0 to ${
            gridSize - 1
          })`,
      });
    }
    if (offGrid.length > 0) {
      return z.NEVER;
    }
    return {
      zoom,
      x,
      y,
      epsg: options.epsg,
      tileSize: options["tile-size"],
      format: options.format,
      updatedWithinDays: options["updated-within-days"],
      status: options.status,
      type: options.type,
      limit: options.limit,
    };
  });

export const planningTile = {
  description:
    "Planning applications within one map tile, for map integrations",
  options: {
    epsg: {
      value: "<code>",
      description:
        "Tile grid projection: 3857 (Web Mercator) or 27700 (British National Grid) (default: 3857)",
    },
    "tile-size": {
      value: "<pixels>",
      description: "Tile size: 256 or 512 (default: 256)",
    },
    format: {
      value: "<format>",
      description:
        "Response format: json, or mvt for a binary Mapbox vector tile written raw to stdout (default: json)",
    },
    "updated-within-days": updatedWithinDaysOptionDescriptor,
    status: statusOptionDescriptor,
    type: typeOptionDescriptor,
    limit: {
      aliases: ["n"],
      value: "<count>",
      description:
        "Number of results, a multiple of 10 between 0 and 2000 (default: 50)",
    },
  },
  help: `Arguments:
  <zoom> <x> <y>  Slippy-map tile coordinates; zoom ${ZOOM.min} to ${ZOOM.max}, x and y within
                  the tile grid for that zoom (0 to 2^zoom - 1)

${environmentHelp}

${exitCodesHelp}`,
  argsSchema: planningTileArgsSchema,
  envSchema,
  async run(context) {
    const args = context.args;
    return await callAndEmit(
      context,
      (options) =>
        client.planningApplicationsInTileV1Get(
          givenParams({
            epsg: args.epsg,
            tile_size: args.tileSize,
            format: args.format,
            updated_within_days: args.updatedWithinDays,
            status: args.status,
            type: args.type,
            limit: args.limit,
          }),
          args.zoom,
          args.x,
          args.y,
          options,
        ),
    );
  },
} satisfies CommandDescriptor<typeof planningTileArgsSchema, typeof envSchema>;
