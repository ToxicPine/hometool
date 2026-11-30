import type { CommandDescriptor } from "@hometool/cli/command";
import {
  regionHelp,
  regionOption,
  regionOptionDescriptor,
  resolveRegionInputs,
} from "@hometool/geojson";
import { z } from "zod";
import { CliError, describeError } from "@hometool/cli/error";
import {
  clientFromEnv,
  envHelp,
  envSchema,
  exitCodesHelp,
} from "../lib/env.ts";
import { perimeterToPolylines } from "../lib/perimeter.ts";
import {
  createSavedPerimeter,
  deleteSavedPerimeter,
  listSavedPerimeters,
  perimeterNameOption,
  readBackNote,
  readBackSavedPerimeter,
  renameSavedPerimeter,
  requireNameAvailable,
  requireSavedPerimeter,
} from "../lib/saved_perimeter.ts";
import { writeJson, writeText } from "@hometool/misc/encoding";
import { RightmoveError } from "../lib/http.ts";

/**
 * The same failure, told with the cleanup this command's half-done writes
 * need. The original keeps its exit code and rides along as the cause.
 */
function withRecoveryGuidance(
  error: unknown,
  guidance: string,
): RightmoveError {
  return new RightmoveError(`${guidance} (${describeError(error)})`, {
    exitCode: error instanceof CliError ? error.exitCode : undefined,
    cause: error,
  });
}

const argsSchema = z
  .object({
    options: z.strictObject({
      name: perimeterNameOption("name"),
      region: regionOption("region"),
    }),
    positionals: z.tuple([z.string().min(1)], {
      error: "expected exactly one <perimeter-name> argument",
    }),
  })
  .transform(({ options, positionals }, ctx) => {
    if (options.name === undefined && options.region.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["options"],
        message: "provide --name, --region or both",
      });
      return z.NEVER;
    }
    return {
      currentName: positionals[0],
      newName: options.name,
      regions: options.region,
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

Rightmove cannot represent polygon holes, so interior rings in replacement
regions are filled in the saved perimeter.

The record carries visibility, judged by part identity against the ids
this write created: "visible" (exactly those parts), "partial" (some not
listed yet), "stray-parts" (parts this write did not create are still
listed), or "not-yet-visible". Rightmove serves the saved-areas listing
stale for up to a minute after a write; anything but "visible" also
prints a note on stderr.

${regionHelp}

${envHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stdout, stderr }) {
    const client = clientFromEnv(env, signal);
    const perimeters = await listSavedPerimeters(client);
    const existing = requireSavedPerimeter(perimeters, args.currentName);
    const finalName = args.newName ?? existing.name;
    if (finalName !== existing.name) {
      requireNameAvailable(perimeters, finalName);
    }
    // Renaming keeps the part ids; replacing mints new ones. Either way the
    // read-back is judged against the exact ids this run owns.
    let expectedPartIds: readonly number[] = existing.partIds;
    if (args.regions.length === 0) {
      await renameSavedPerimeter(client, existing, finalName);
    } else {
      const { regions } = await resolveRegionInputs(args.regions, signal);
      const polylines = regions.flatMap((region) =>
        perimeterToPolylines(region.geometry),
      );

      // Create before delete so a failure cannot lose the perimeter — but a
      // partial create (or a failed delete) leaves old and new parts
      // coexisting under names that perimeter-list groups together, so say
      // exactly what was left behind instead of failing opaquely.
      try {
        expectedPartIds = await createSavedPerimeter(
          client,
          finalName,
          polylines,
        );
      } catch (error) {
        throw withRecoveryGuidance(
          error,
          `replacing "${existing.name}" failed while creating the new parts; the old parts are untouched, but some new parts named "${finalName}" may exist — run perimeter-list and delete strays before retrying`,
        );
      }
      try {
        await deleteSavedPerimeter(client, existing);
      } catch (error) {
        throw withRecoveryGuidance(
          error,
          `the replacement parts for "${finalName}" were created, but deleting the old parts failed; perimeter-list now groups old and new parts together — delete the old part ids (${existing.partIds.join(
            ", ",
          )}) before searching`,
        );
      }
    }
    const readBack = await readBackSavedPerimeter(
      client,
      finalName,
      expectedPartIds,
    );
    const note = readBackNote(readBack);
    if (note !== undefined) {
      await writeText(stderr, note);
    }
    await writeJson(stdout, readBack);
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
