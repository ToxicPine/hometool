import type { CommandDescriptor } from "@hometool/cli/command";
import { regionSelectionSchema, resolveRegionInputs } from "@hometool/geojson";
import { z } from "zod";
import {
  clientFromEnv,
  envHelp,
  envSchema,
  exitCodesHelp,
} from "../lib/env.ts";
import { stringOption } from "@hometool/misc/options";
import { perimeterToPolylines } from "../lib/perimeter.ts";
import { regionOptionDescriptor } from "../lib/search_options.ts";
import {
  createSavedPerimeter,
  deleteSavedPerimeter,
  findSavedPerimeter,
  findSavedPerimeterAfterWrite,
  listSavedPerimeters,
  perimeterNameSchema,
  renameSavedPerimeter,
  requireSavedPerimeter,
} from "../lib/saved_perimeter.ts";
import { writeJson } from "@hometool/misc/encoding";
import { RightmoveError } from "../lib/http.ts";

// Wraps a failure with recovery guidance while keeping its status/exit code.
function amendMessage(error: unknown, context: string): Error {
  const detail = error instanceof Error ? error.message : String(error);
  if (error instanceof RightmoveError) {
    return new RightmoveError(`${context} (${detail})`, {
      status: error.status,
      exitCode: error.exitCode,
    });
  }
  return new Error(`${context} (${detail})`);
}

const argsSchema = z
  .object({
    options: z.strictObject({
      name: stringOption("name"),
      region: z.array(regionSelectionSchema).optional(),
    }),
    positionals: z.tuple([z.string().min(1)], {
      error: "expected exactly one <perimeter-name> argument",
    }),
  })
  .transform(({ options, positionals }, ctx) => {
    const regions = options.region ?? [];
    if (options.name === undefined && regions.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["options"],
        message: "provide --name, --region or both",
      });
      return z.NEVER;
    }
    if (options.name !== undefined) {
      const name = perimeterNameSchema("name").safeParse(options.name);
      if (!name.success) {
        ctx.addIssue({
          code: "custom",
          path: ["options", "name"],
          message: name.error.issues[0]?.message ?? "invalid --name",
        });
        return z.NEVER;
      }
    }
    return {
      currentName: positionals[0],
      newName: options.name,
      regions,
    };
  });

export const perimeterUpdate = {
  description: "Rename a saved search perimeter or replace its region",
  options: {
    name: {
      aliases: ["n"],
      value: "<name>",
      description: "New name for the saved perimeter",
    },
    region: regionOptionDescriptor,
  },
  help: `Arguments:
  <perimeter-name>   Name shown by perimeter-list

--name renames every part in place. Rightmove cannot reshape a drawn
area, so --region stores replacement regions and deletes the old parts —
the parts get NEW ids, printed with the updated record.

Region files must be GeoJSON FeatureCollections whose features each carry
a unique id; add #id to pick one when a file holds several.

${envHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stdout }) {
    const client = clientFromEnv(env, signal);
    const perimeters = await listSavedPerimeters(client);
    const existing = requireSavedPerimeter(perimeters, args.currentName);
    const finalName = args.newName ?? existing.name;
    if (
      finalName !== existing.name &&
      findSavedPerimeter(perimeters, finalName) !== undefined
    ) {
      throw new Error(
        `a saved perimeter named "${finalName}" already exists`,
      );
    }
    let expectedParts = existing.partIds.length;
    if (args.regions.length === 0) {
      await renameSavedPerimeter(client, existing, finalName);
    } else {
      const { regions } = await resolveRegionInputs(args.regions, signal);
      const polylines = regions.flatMap((region) =>
        perimeterToPolylines(region.geometry)
      );
      expectedParts = polylines.length;
      // Create before delete so a failure cannot lose the perimeter — but a
      // partial create (or a failed delete) leaves old and new parts
      // coexisting under names that perimeter-list groups together, so say
      // exactly what was left behind instead of failing opaquely.
      try {
        await createSavedPerimeter(client, finalName, polylines);
      } catch (error) {
        throw amendMessage(
          error,
          `replacing "${existing.name}" failed while creating the new parts; the old parts are untouched, but some new parts named "${finalName}" may exist — run perimeter-list and delete strays before retrying`,
        );
      }
      try {
        await deleteSavedPerimeter(client, existing);
      } catch (error) {
        throw amendMessage(
          error,
          `the replacement parts for "${finalName}" were created, but deleting the old parts failed; perimeter-list now groups old and new parts together — delete the old part ids (${
            existing.partIds.join(", ")
          }) before searching`,
        );
      }
    }
    const updated = await findSavedPerimeterAfterWrite(
      client,
      finalName,
      expectedParts,
    );
    await writeJson(stdout, updated ?? { name: finalName });
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
