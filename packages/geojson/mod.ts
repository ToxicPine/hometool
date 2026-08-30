import type {
  Feature,
  FeatureCollection,
  Geometry,
  MultiPolygon,
  Polygon,
} from "geojson";
import { z } from "zod";
import { CliError, EXIT_USAGE } from "@hometool/cli/error";
import {
  GeoJSONFeatureCollectionSchema,
  GeoJSONFeatureSchema,
} from "zod-geojson";

// Every feature carries an id so that regions can be selected as path#id and
// so that operations can say which features they consumed. Unknown members are
// preserved on the way through, which is why the schemas are loose.
export type InputFeature =
  & Feature<Geometry>
  & { id: string | number }
  & Record<string, unknown>;

export type InputFeatureCollection =
  & Omit<FeatureCollection, "features">
  & { features: InputFeature[] }
  & Record<string, unknown>;

const inputFeatureSchema = GeoJSONFeatureSchema.safeExtend({
  id: z.union([z.string(), z.number()]),
}).loose();

const inputFeatureCollectionSchema: z.ZodType<InputFeatureCollection, unknown> =
  GeoJSONFeatureCollectionSchema.safeExtend({
    features: z.array(inputFeatureSchema),
  }).loose().superRefine(({ features }, ctx) => {
    const ids = new Set<string>();
    for (let index = 0; index < features.length; index++) {
      const id = String(features[index].id);
      if (ids.has(id)) {
        ctx.addIssue({
          code: "custom",
          path: ["features", index, "id"],
          message: `duplicate feature id ${JSON.stringify(id)}`,
        });
      }
      ids.add(id);
    }
  });

export type ParsedFeatureCollection = z.output<
  typeof GeoJSONFeatureCollectionSchema
>;

function parseGeoJSON<Output>(
  schema: z.ZodType<Output>,
  document: unknown,
  source?: string,
): Output {
  const parsed = schema.safeParse(document);
  if (parsed.success) {
    return parsed.data;
  }
  const issue = parsed.error.issues[0];
  const message = issue === undefined
    ? "invalid GeoJSON"
    : issue.path.length === 0
    ? issue.message
    : `${issue.path.map(String).join(".")}: ${issue.message}`;
  throw new CliError(
    `invalid GeoJSON${source === undefined ? "" : ` in ${source}`}: ${message}`,
  );
}

export function parseFeatureCollection(
  document: unknown,
  source?: string,
): ParsedFeatureCollection {
  return parseGeoJSON(GeoJSONFeatureCollectionSchema, document, source);
}

export type RegionFeature = Feature<Polygon | MultiPolygon> & {
  id: InputFeature["id"];
};

export interface RegionInputFile {
  collection: InputFeatureCollection;
  selectedIds: Set<string>;
}

export interface ResolvedRegionInputs {
  regions: RegionFeature[];
  files: RegionInputFile[];
}

export interface RegionSelection {
  path: string;
  selectedId: string | undefined;
}

// A region is named as a file path, optionally suffixed with #<feature id>.
export const regionSelectionSchema: z.ZodType<RegionSelection, string> = z
  .string().transform((selection, ctx) => {
    const separator = selection.lastIndexOf("#");
    const path = separator === -1 ? selection : selection.slice(0, separator);
    const selectedId = separator === -1
      ? undefined
      : selection.slice(separator + 1);
    if (path.length === 0) {
      ctx.addIssue({
        code: "custom",
        message: "region path must not be empty",
      });
    }
    if (selectedId !== undefined && selectedId.length === 0) {
      ctx.addIssue({ code: "custom", message: "region id must not be empty" });
    }
    if (path.length === 0 || selectedId === "") {
      return z.NEVER;
    }
    return { path, selectedId };
  });

export async function readFeatureCollection(
  path: string,
  signal: AbortSignal,
): Promise<InputFeatureCollection> {
  let text: string;
  try {
    text = await Deno.readTextFile(path, { signal });
  } catch (error: unknown) {
    throw new CliError(
      `could not read ${path}: ${
        error instanceof Error ? error.message : String(error)
      }`,
      { cause: error },
    );
  }
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch (error: unknown) {
    throw new CliError(
      `invalid GeoJSON in ${path}: ${
        error instanceof Error ? error.message : String(error)
      }`,
      { cause: error },
    );
  }
  return parseGeoJSON(inputFeatureCollectionSchema, document, path);
}

export async function resolveRegionInputs(
  selections: readonly RegionSelection[],
  signal: AbortSignal,
): Promise<ResolvedRegionInputs> {
  const filesByPath = new Map<string, RegionInputFile>();
  const regions: RegionFeature[] = [];
  for (const selection of selections) {
    const { path, selectedId } = selection;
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
    let file = filesByPath.get(canonicalPath);
    if (file === undefined) {
      const collection = await readFeatureCollection(path, signal);
      file = { collection, selectedIds: new Set() };
      filesByPath.set(canonicalPath, file);
    }
    const regionCandidates: RegionFeature[] = [];
    for (const feature of file.collection.features) {
      if (
        feature.geometry.type === "Polygon" ||
        feature.geometry.type === "MultiPolygon"
      ) {
        regionCandidates.push({
          ...feature,
          geometry: feature.geometry,
        });
      }
    }
    const candidateIds = regionCandidates.map((feature) =>
      JSON.stringify(String(feature.id))
    ).join(", ");
    let selectedRegion: RegionFeature | undefined;
    if (selectedId === undefined) {
      if (regionCandidates.length === 1) {
        selectedRegion = regionCandidates[0];
      } else {
        throw new CliError(
          regionCandidates.length === 0
            ? `${path} has no region features (candidates: none)`
            : `${path} has several region features; select one by id (candidates: ${candidateIds})`,
          { exitCode: EXIT_USAGE },
        );
      }
    } else {
      selectedRegion = regionCandidates.find((feature) =>
        String(feature.id) === selectedId
      );
      if (selectedRegion === undefined) {
        throw new CliError(
          `unknown region id ${
            JSON.stringify(selectedId)
          } for ${path} (candidates: ${candidateIds || "none"})`,
          { exitCode: EXIT_USAGE },
        );
      }
    }
    file.selectedIds.add(String(selectedRegion.id));
    regions.push(selectedRegion);
  }
  return { regions, files: [...filesByPath.values()] };
}
