import type { CommandDescriptor } from "@hometool/cli/command";
import type { FeatureCollection, Geometry } from "geojson";
import { z } from "zod";
import {
  type InputFeatureCollection,
  readFeatureCollection,
} from "@hometool/geojson";

const encoder = new TextEncoder();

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
  <output-file>            Output GeoJSON file`,
  argsSchema,
  envSchema,
  async run({ args, signal, stderr }) {
    const collectionsByPath = new Map<string, InputFeatureCollection>();
    for (const path of args.inputs) {
      let canonicalPath: string;
      try {
        canonicalPath = await Deno.realPath(path);
      } catch (error: unknown) {
        throw new Error(
          `could not read ${path}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
      if (!collectionsByPath.has(canonicalPath)) {
        collectionsByPath.set(
          canonicalPath,
          await readFeatureCollection(path, signal),
        );
      }
    }
    const collections = [...collectionsByPath.values()];
    const featureIds = new Set<string>();
    for (const collection of collections) {
      for (const feature of collection.features) {
        const id = String(feature.id);
        if (featureIds.has(id)) {
          await stderr.write(
            encoder.encode(
              `error: duplicate feature id ${
                JSON.stringify(id)
              } across input files\n`,
            ),
          );
          return 1;
        }
        featureIds.add(id);
      }
    }
    const sourceCollectionMetadata = collections.flatMap((collection) => {
      const {
        type: _type,
        features: _features,
        ...metadata
      } = collection;
      return Object.keys(metadata).length === 0 ? [] : [metadata];
    });
    const output: FeatureCollection<Geometry> = {
      ...(sourceCollectionMetadata.length === 0
        ? {}
        : { sources: sourceCollectionMetadata }),
      type: "FeatureCollection",
      features: collections.flatMap(({ features }) => features),
    };
    await Deno.writeTextFile(
      args.outputFile,
      JSON.stringify(output, null, 2) + "\n",
      { signal },
    );
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
