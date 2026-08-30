import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import * as client from "@crystalroof-client/generated/client.ts";
import { PlanningApplicationsClosestV1GetParams } from "@crystalroof-client/generated/schemas/planningApplicationsClosestV1GetParams.zod.ts";
import { PlanningApplicationsInTileV1GetParams } from "@crystalroof-client/generated/schemas/planningApplicationsInTileV1GetParams.zod.ts";
import {
  callAndEmit,
  environmentHelp,
  envSchema,
  locationArgumentHelp,
} from "../lib/api.ts";
import {
  enumValues,
  integerValue,
  maybe,
  multiValue,
  rawOptions,
  singleValue,
  toggle,
} from "../lib/args.ts";
import { locationSchema } from "../lib/location.ts";

const statuses = enumValues(
  PlanningApplicationsClosestV1GetParams.shape.status,
);
const types = enumValues(PlanningApplicationsClosestV1GetParams.shape.type);
const epsgValues = enumValues(PlanningApplicationsInTileV1GetParams.shape.epsg);
const tileSizes = enumValues(
  PlanningApplicationsInTileV1GetParams.shape.tile_size,
);
const formats = enumValues(PlanningApplicationsInTileV1GetParams.shape.format);

function enumListSchema(allowed: readonly string[], name: string) {
  return maybe(z.array(z.enum(allowed)), (issue) => {
    const given = Array.isArray(issue.input) ? issue.input : [issue.input];
    const invalid = given.filter((value) => !allowed.includes(String(value)));
    return `option --${name} has invalid value${
      invalid.length === 1 ? "" : "s"
    } ${invalid.map((value) => `"${value}"`).join(", ")}; allowed: ${
      allowed.join(", ")
    }`;
  });
}

const UPDATED_WITHIN_DAYS = { min: 7, max: 36500 };

const planningArgsSchema = z
  .object({
    options: rawOptions([
      "status",
      "type",
      "updated-within-days",
      "documents",
      "limit",
    ]),
    positionals: z.tuple([z.string()], {
      error: "expected exactly one <location> argument",
    }),
  })
  .transform(({ options, positionals }, ctx) => ({
    location: positionals[0],
    status: multiValue(options.status, "status", ctx),
    type: multiValue(options.type, "type", ctx),
    updatedWithinDays: integerValue(
      options["updated-within-days"],
      "updated-within-days",
      ctx,
      UPDATED_WITHIN_DAYS,
    ),
    documents: toggle(options.documents, "documents", ctx),
    limit: integerValue(options.limit, "limit", ctx, { min: 0, max: 100 }),
  }))
  .pipe(z.object({
    location: locationSchema,
    status: enumListSchema(statuses, "status"),
    type: enumListSchema(types, "type"),
    updatedWithinDays: maybe(z.number()),
    documents: z.boolean(),
    limit: maybe(z.number()),
  }));

export const planning = {
  description:
    "Closest planning applications, filterable by status, type and age",
  options: {
    status: {
      aliases: ["s"],
      value: "<status[,status]>",
      description: `Application status: ${
        statuses.join(", ")
      } (repeatable; default: all)`,
    },
    type: {
      aliases: ["t"],
      value: "<type[,type]>",
      description: `Application type: ${
        types.join(", ")
      } (repeatable; default: all)`,
    },
    "updated-within-days": {
      value: "<days>",
      description:
        "Only applications updated within this many days, 7 to 36500 (default: 3650)",
    },
    documents: {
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

${environmentHelp}`,
  argsSchema: planningArgsSchema,
  envSchema,
  async run(context) {
    const args = context.args;
    return await callAndEmit(
      context,
      (options) =>
        client.planningApplicationsClosestV1Get(
          args.location,
          PlanningApplicationsClosestV1GetParams.partial().parse({
            ...(args.status === undefined ? {} : { status: args.status }),
            ...(args.type === undefined ? {} : { type: args.type }),
            ...(args.updatedWithinDays === undefined
              ? {}
              : { updated_within_days: args.updatedWithinDays }),
            ...(args.documents ? { documents: true } : {}),
            ...(args.limit === undefined ? {} : { limit: args.limit }),
          }),
          options,
        ),
    );
  },
} satisfies CommandDescriptor<typeof planningArgsSchema, typeof envSchema>;

const planningDetailsArgsSchema = z.object({
  options: rawOptions([]),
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

${environmentHelp}`,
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

const planningTileArgsSchema = z
  .object({
    options: rawOptions([
      "epsg",
      "tile-size",
      "format",
      "updated-within-days",
      "status",
      "type",
      "limit",
    ]),
    positionals: z.tuple([z.string(), z.string(), z.string()], {
      error: "expected exactly three arguments: <zoom> <x> <y>",
    }),
  })
  .transform(({ options, positionals }, ctx) => {
    const coordinates = positionals.map((raw, index) => {
      const value = Number(raw);
      if (!Number.isInteger(value) || value < 0) {
        ctx.addIssue({
          code: "custom",
          path: ["positionals", index],
          message: `tile coordinate "${raw}" must be a non-negative integer`,
        });
        return 0;
      }
      return value;
    });
    return {
      zoom: coordinates[0],
      x: coordinates[1],
      y: coordinates[2],
      epsg: singleValue(options.epsg, "epsg", ctx),
      tileSize: singleValue(options["tile-size"], "tile-size", ctx),
      format: singleValue(options.format, "format", ctx),
      updatedWithinDays: integerValue(
        options["updated-within-days"],
        "updated-within-days",
        ctx,
        UPDATED_WITHIN_DAYS,
      ),
      status: multiValue(options.status, "status", ctx),
      type: multiValue(options.type, "type", ctx),
      limit: integerValue(options.limit, "limit", ctx, {
        min: 0,
        max: 2000,
        multipleOf: 10,
      }),
    };
  })
  .pipe(z.object({
    zoom: z.number().min(13, { error: "zoom must be between 13 and 20" }).max(
      20,
      { error: "zoom must be between 13 and 20" },
    ),
    x: z.number(),
    y: z.number(),
    epsg: maybe(
      z.enum(epsgValues),
      `option --epsg must be one of: ${epsgValues.join(", ")}`,
    ),
    tileSize: maybe(
      z.enum(tileSizes),
      `option --tile-size must be one of: ${tileSizes.join(", ")}`,
    ),
    format: maybe(
      z.enum(formats),
      `option --format must be one of: ${formats.join(", ")}`,
    ),
    updatedWithinDays: maybe(z.number()),
    status: enumListSchema(statuses, "status"),
    type: enumListSchema(types, "type"),
    limit: maybe(z.number()),
  }))
  .superRefine((args, ctx) => {
    // A slippy-map tile grid at zoom z is 2^z tiles wide and tall.
    const gridSize = 2 ** args.zoom;
    for (const axis of ["x", "y"] as const) {
      if (args[axis] >= gridSize) {
        ctx.addIssue({
          code: "custom",
          path: [axis],
          message: `tile ${axis}=${
            args[axis]
          } does not exist at zoom ${args.zoom} (valid range: 0 to ${
            gridSize - 1
          })`,
        });
      }
    }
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
    "updated-within-days": {
      value: "<days>",
      description:
        "Only applications updated within this many days, 7 to 36500 (default: 3650)",
    },
    status: {
      aliases: ["s"],
      value: "<status[,status]>",
      description: `Application status: ${
        statuses.join(", ")
      } (repeatable; default: all)`,
    },
    type: {
      aliases: ["t"],
      value: "<type[,type]>",
      description: `Application type: ${
        types.join(", ")
      } (repeatable; default: all)`,
    },
    limit: {
      aliases: ["n"],
      value: "<count>",
      description:
        "Number of results, a multiple of 10 between 0 and 2000 (default: 50)",
    },
  },
  help: `Arguments:
  <zoom> <x> <y>  Slippy-map tile coordinates; zoom 13 to 20, x and y within
                  the tile grid for that zoom (0 to 2^zoom - 1)

${environmentHelp}`,
  argsSchema: planningTileArgsSchema,
  envSchema,
  async run(context) {
    const args = context.args;
    return await callAndEmit(
      context,
      (options) =>
        client.planningApplicationsInTileV1Get(
          PlanningApplicationsInTileV1GetParams.partial().parse({
            ...(args.epsg === undefined ? {} : { epsg: args.epsg }),
            ...(args.tileSize === undefined
              ? {}
              : { tile_size: args.tileSize }),
            ...(args.format === undefined ? {} : { format: args.format }),
            ...(args.updatedWithinDays === undefined
              ? {}
              : { updated_within_days: args.updatedWithinDays }),
            ...(args.status === undefined ? {} : { status: args.status }),
            ...(args.type === undefined ? {} : { type: args.type }),
            ...(args.limit === undefined ? {} : { limit: args.limit }),
          }),
          args.zoom,
          args.x,
          args.y,
          options,
        ),
    );
  },
} satisfies CommandDescriptor<typeof planningTileArgsSchema, typeof envSchema>;
