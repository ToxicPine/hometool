import type { CommandDescriptor } from "@hometool/cli/command";
import { z } from "zod";
import { CliError, describeError, EXIT_USAGE } from "@hometool/cli/error";
import {
  collectSourceMetadata,
  type InputFeatureCollection,
  readFeatureCollection,
  requireUniqueFeatureIds,
  writeFeatureCollection,
} from "@hometool/geojson";
import { writeJson } from "@hometool/misc/encoding";
import { repeatableOption } from "@hometool/misc/options";
import { envSchema, exitCodesHelp } from "../lib/env.ts";

const argsSchema = z.object({
  options: z.strictObject({
    input: repeatableOption("input"),
  }),
  positionals: z.tuple([z.string()], {
    error: "expected exactly one <output-file> argument",
  }),
}).transform(({ options, positionals }, ctx) => {
  if (options.input.length === 0) {
    ctx.addIssue({
      code: "custom",
      path: ["options", "input"],
      message: "expected at least one --input (-i) option",
    });
    return z.NEVER;
  }
  return { inputs: options.input, outputFile: positionals[0] };
});

export const mergeCommand = {
  description: "Combine every feature from one or more files",
  options: {
    input: {
      aliases: ["i"],
      value: "<path>",
      description: "Input file (repeatable)",
    },
  },
  help: `Arguments:
  <output-file>            Output GeoJSON file

Concatenates the features of the input files into one FeatureCollection.
A single --input is allowed: it rewrites one file in this workspace's own
shape. Every feature must carry a unique id — a clash across files is an
error, and giving the same file twice is refused rather than silently
deduped.

Foreign members of the input collections (anything besides type and
features) are kept as entries in a top-level "sources" array; a previous
run's own sources entries are carried over flat, so re-merging an output
never nests them deeper.

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, signal, stdout }) {
    const collectionsByPath = new Map<string, InputFeatureCollection>();
    for (const path of args.inputs) {
      let canonicalPath: string;
      try {
        canonicalPath = await Deno.realPath(path);
      } catch (error: unknown) {
        throw new CliError(`could not read ${path}: ${describeError(error)}`, {
          cause: error,
        });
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
    const features = collections.flatMap(({ features }) => features);
    await writeFeatureCollection(
      args.outputFile,
      collectSourceMetadata(collections),
      features,
      signal,
    );
    await writeJson(stdout, {
      inputs: collections.length,
      features: features.length,
      outputFile: args.outputFile,
    });
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
