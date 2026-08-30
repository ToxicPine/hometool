import type { CommandDescriptor } from "@hometool/cli/command";
import { regionSelectionSchema, resolveRegionInputs } from "@hometool/geojson";
import { z } from "zod";
import {
  authedEnvHelp,
  clientFromEnv,
  exitCodesHelp,
  optionalAuthEnvSchema,
} from "../lib/env.ts";
import { stringOption } from "../lib/options.ts";
import { perimeterToPolylines } from "../lib/perimeter.ts";
import { regionOptionDescriptor } from "../lib/search_options.ts";
import {
  createSavedPerimeter,
  findSavedPerimeter,
  findSavedPerimeterAfterWrite,
  listSavedPerimeters,
  perimeterNameSchema,
} from "../lib/saved_perimeter.ts";
import { encoder } from "../lib/encoding.ts";

const argsSchema = z
  .object({
    options: z.strictObject({
      name: stringOption("name"),
      region: z.array(regionSelectionSchema).optional(),
    }),
    positionals: z.tuple([], {
      error: "perimeter-create does not take positional arguments",
    }),
  })
  .transform(({ options }, ctx) => {
    const regions = options.region ?? [];
    if (options.name === undefined || regions.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["options"],
        message: "both --name and at least one --region are required",
      });
      return z.NEVER;
    }
    const name = perimeterNameSchema("name").safeParse(options.name);
    if (!name.success) {
      ctx.addIssue({
        code: "custom",
        path: ["options", "name"],
        message: name.error.issues[0]?.message ?? "invalid --name",
      });
      return z.NEVER;
    }
    return { name: name.data, regions };
  });

export const perimeterCreate = {
  description: "Save a GeoJSON region as a named Rightmove search perimeter",
  options: {
    name: {
      aliases: ["n"],
      value: "<name>",
      description: "Name for the saved perimeter",
    },
    region: regionOptionDescriptor,
  },
  help: `Saves the selected regions under one name and prints the record
(name, partIds, updatedAt, perimeter as GeoJSON). Each polygon becomes one
Rightmove drawn area — named <name>/1, <name>/2, ... — but the set is
always presented and searched as a single perimeter (search --location
saved-perimeter:<name>). Rightmove may normalise the outlines you upload.

Region files must be GeoJSON FeatureCollections whose features each carry
a unique id; add #id to pick one when a file holds several. Repeat
--region to combine several into one perimeter.

${authedEnvHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema: optionalAuthEnvSchema,
  async run({ args, env, signal, stdout }) {
    const client = clientFromEnv(env, signal);
    const existing = await listSavedPerimeters(client);
    if (findSavedPerimeter(existing, args.name) !== undefined) {
      throw new Error(
        `a saved perimeter named "${args.name}" already exists (use perimeter-update or pick another name)`,
      );
    }
    const { regions } = await resolveRegionInputs(args.regions, signal);
    const polylines = regions.flatMap((region) =>
      perimeterToPolylines(region.geometry)
    );
    const partIds = await createSavedPerimeter(client, args.name, polylines);
    const created = await findSavedPerimeterAfterWrite(
      client,
      args.name,
      partIds.length,
    );
    await stdout.write(
      encoder.encode(
        JSON.stringify(created ?? { name: args.name, partIds }, null, 2) +
          "\n",
      ),
    );
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof optionalAuthEnvSchema>;
