import type { CommandDescriptor } from "@hometool/cli/command";
import { z } from "zod";
import { CliError, EXIT_USAGE } from "@hometool/cli/error";
import {
  type InputFeatureCollection,
  readFeatureCollection,
} from "@hometool/geojson";
import {
  collectSourceMetadata,
  requireUniqueFeatureIds,
  writeFeatureCollection,
} from "../lib/output.ts";

const argsSchema = z.object({
  options: z.strictObject({
    input: z.array(z.string()).optional(),
  }),
  positionals: z.tuple([z.string()], {
    error: "expected exactly one <output-file> argument",
  }),
}).transform(({ options, positionals }, ctx) => {
  const inputs = options.input ?? [];
  if (inputs.length < 2) {
    ctx.addIssue({
      code: "custom",
      path: ["options", "input"],
      message: "expected at least two --input (-i) options",
    });
    return z.NEVER;
  }
  return { inputs, outputFile: positionals[0] };
});

const envSchema = z.object({});

export const mergeCommand = {
  description: "Combine every feature from two or more files",
  options: {
    input: {
      aliases: ["i"],
      value: "<path>",
      description: "Input file (repeatable)",
    },
  },
  help: `Arguments:
  <output-file>            Output GeoJSON file

Concatenates the features of every input file into one FeatureCollection.
Every feature must carry a unique id — a clash across files is an error,
and giving the same file twice is refused rather than silently deduped.

Foreign members of the input collections (anything besides type and
features) are kept as entries in a top-level "sources" array; a previous
run's own sources entries are carried over flat, so re-merging an output
never nests them deeper.`,
  argsSchema,
  envSchema,
  async run({ args, signal }) {
    const collectionsByPath = new Map<string, InputFeatureCollection>();
    for (const path of args.inputs) {
      let canonicalPath: string;
      try {
        canonicalPath = await Deno.realPath(path);
      } catch (error: unknown) {
        throw new CliError(
          `could not read ${path}: ${
            error instanceof Error ? error.message : String(error)
          }`,
          { cause: error },
        );
      }
      if (collectionsByPath.has(canonicalPath)) {
        throw new CliError(`input file ${path} is given more than once`, {
          exitCode: EXIT_USAGE,
        });
      }
      collectionsByPath.set(
        canonicalPath,
        await readFeatureCollection(path, signal),
      );
    }
    const collections = [...collectionsByPath.values()];
    requireUniqueFeatureIds(collections);
    await writeFeatureCollection(
      args.outputFile,
      collectSourceMetadata(collections),
      collections.flatMap(({ features }) => features),
      signal,
    );
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
