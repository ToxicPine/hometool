import type { CommandDescriptor } from "@hometool/cli/command";
import {
  regionHelp,
  regionOption,
  regionOptionDescriptor,
  resolveRegionInputs,
} from "@hometool/geojson";
import { z } from "zod";
import {
  clientFromEnv,
  envHelp,
  envSchema,
  exitCodesHelp,
} from "../lib/env.ts";
import { perimeterToPolylines } from "../lib/perimeter.ts";
import {
  createSavedPerimeter,
  listSavedPerimeters,
  perimeterNameOption,
  readBackNote,
  readBackSavedPerimeter,
  requireNameAvailable,
} from "../lib/saved_perimeter.ts";
import { writeJson, writeText } from "@hometool/misc/encoding";

const argsSchema = z
  .object({
    options: z.strictObject({
      name: perimeterNameOption("name"),
      region: regionOption("region"),
    }),
    positionals: z.tuple([], {
      error: "perimeter-create does not take positional arguments",
    }),
  })
  .transform(({ options }, ctx) => {
    if (options.name === undefined || options.region.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["options"],
        message: "both --name and at least one --region are required",
      });
      return z.NEVER;
    }
    return { name: options.name, regions: options.region };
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
(name, visibility, expectedPartIds, partIds, updatedAt, perimeter as
GeoJSON). Each polygon becomes one Rightmove drawn area — named
<name>/1, <name>/2, ... — but the set is always presented and searched as
a single perimeter (search --location saved-perimeter:<name>). Rightmove
may normalise the outlines you upload. Because Rightmove cannot represent
polygon holes, interior rings are filled in the saved perimeter.

Rightmove serves the saved-areas listing stale for up to a minute after a
write, so a perimeter can be created and not yet readable: visibility
says which of the three that is ("visible", "partial", "not-yet-visible")
and a note on stderr says what to check.

${regionHelp} Repeat --region to combine several into one perimeter.

${envHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stdout, stderr }) {
    const client = clientFromEnv(env, signal);
    requireNameAvailable(await listSavedPerimeters(client), args.name);
    const { regions } = await resolveRegionInputs(args.regions, signal);
    const polylines = regions.flatMap((region) =>
      perimeterToPolylines(region.geometry),
    );
    const partIds = await createSavedPerimeter(client, args.name, polylines);
    const readBack = await readBackSavedPerimeter(client, args.name, partIds);
    const note = readBackNote(readBack);
    if (note !== undefined) {
      await writeText(stderr, note);
    }
    await writeJson(stdout, readBack);
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
