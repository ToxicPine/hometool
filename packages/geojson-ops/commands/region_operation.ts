import intersect from "@turf/intersect";
import union from "@turf/union";
import type { CommandDescriptor } from "@hometool/cli/command";
import type {
  FeatureCollection,
  Geometry,
  MultiPolygon,
  Polygon,
} from "geojson";
import { z } from "zod";
import { regionSelectionSchema, resolveRegionInputs } from "@hometool/geojson";

const encoder = new TextEncoder();

const argsSchema = z.object({
  options: z.strictObject({
    input: z.array(regionSelectionSchema).optional(),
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

const optionDescriptors = {
  input: {
    aliases: ["i"],
    value: "<path[#id]>",
    description: "Region file (repeatable; add #id if it has several)",
  },
};

const help = `Arguments:
  <output-file>            Output GeoJSON file`;

type RegionOperation = (
  features: FeatureCollection<Polygon | MultiPolygon>,
) => { geometry: Polygon | MultiPolygon } | null;

function createRegionOperationCommand(
  description: string,
  operation: RegionOperation,
) {
  return {
    description,
    options: optionDescriptors,
    help,
    argsSchema,
    envSchema,
    async run({ args, signal, stderr }) {
      const { files, regions } = await resolveRegionInputs(args.inputs, signal);
      const featureIds = new Set<string>();
      for (const file of files) {
        for (const feature of file.collection.features) {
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
      const operationResult = operation({
        type: "FeatureCollection",
        features: regions,
      });
      let outputId: string;
      do {
        outputId = Array.from(
          crypto.getRandomValues(new Uint8Array(6)),
          (byte) => byte.toString(16).padStart(2, "0"),
        ).join("");
      } while (featureIds.has(outputId));
      const preservedFeatures = files.flatMap((file) =>
        file.collection.features.filter((feature) =>
          !file.selectedIds.has(String(feature.id))
        )
      );
      const sourceCollectionMetadata = files.flatMap(({ collection }) => {
        const {
          type: _type,
          features: _features,
          ...metadata
        } = collection;
        return Object.keys(metadata).length === 0 ? [] : [metadata];
      });
      const sourceRegionMetadata = regions.map((region) => {
        const {
          type: _type,
          geometry: _geometry,
          ...metadata
        } = region;
        return metadata;
      });
      const output: FeatureCollection<Geometry> = {
        ...(sourceCollectionMetadata.length === 0
          ? {}
          : { sources: sourceCollectionMetadata }),
        type: "FeatureCollection",
        features: [...preservedFeatures, {
          type: "Feature",
          id: outputId,
          properties: {
            sources: sourceRegionMetadata,
          },
          geometry: {
            type: "MultiPolygon",
            coordinates: operationResult === null
              ? []
              : operationResult.geometry.type === "Polygon"
              ? [operationResult.geometry.coordinates]
              : operationResult.geometry.coordinates,
          },
        }],
      };
      await Deno.writeTextFile(
        args.outputFile,
        JSON.stringify(output, null, 2) + "\n",
        { signal },
      );
      return 0;
    },
  } satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
}

export const unionCommand = createRegionOperationCommand(
  "Replace selected regions with their combined area",
  union,
);

export const intersectionCommand = createRegionOperationCommand(
  "Replace selected regions with their shared area",
  intersect,
);
