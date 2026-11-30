import { realpath } from "node:fs/promises";
import type { Feature, MultiPolygon, Polygon } from "geojson";
import { z } from "zod";
import type { CommandOptionDescriptor } from "@hometool/cli/command";
import { CliError, EXIT_USAGE } from "@hometool/cli/error";
import { repeatableOption } from "@hometool/misc/options";
import {
  type InputFeature,
  type InputFeatureCollection,
  readFeatureCollection,
} from "./format.ts";

export type RegionFeature = Feature<Polygon | MultiPolygon> & {
  id: InputFeature["id"];
} & Record<string, unknown>;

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
  .string()
  .transform((selection, ctx) => {
    const separator = selection.lastIndexOf("#");
    const path = separator === -1 ? selection : selection.slice(0, separator);
    const selectedId =
      separator === -1 ? undefined : selection.slice(separator + 1);
    if (path.length === 0) {
      ctx.addIssue({
        code: "custom",
        message: "region path must not be empty",
      });
      return z.NEVER;
    }
    if (selectedId === "") {
      ctx.addIssue({ code: "custom", message: "region id must not be empty" });
      return z.NEVER;
    }
    return { path, selectedId };
  });

/**
 * The `--region` option as commands should declare it: repeatable, and
 * rejecting a bare `--region` by name rather than leaking a type error from
 * the selection syntax underneath.
 */
export function regionOption(
  flag: string,
): z.ZodType<RegionSelection[], (string | true)[] | undefined> {
  return repeatableOption(flag).pipe(z.array(regionSelectionSchema));
}

/** A repeatable region option for commands that require at least one. */
export function requiredRegionOption(
  flag: string,
  alias?: string,
): z.ZodType<RegionSelection[], (string | true)[] | undefined> {
  const renderedFlag =
    alias === undefined ? `--${flag}` : `--${flag} (-${alias})`;
  return regionOption(flag).refine((regions) => regions.length > 0, {
    error: `expected at least one ${renderedFlag} option`,
  });
}

export const regionOptionDescriptor: CommandOptionDescriptor = {
  aliases: ["r"],
  value: "<path[#id]>",
  description: "Region file (repeatable; add #id if it has several)",
};

/** The paragraph every region-taking command's help ends up needing. */
export const regionHelp = `Region files must be GeoJSON FeatureCollections whose features each carry
a unique id; add #id to pick one when a file holds several.`;

function isRegionFeature(feature: InputFeature): feature is RegionFeature {
  return (
    feature.geometry.type === "Polygon" ||
    feature.geometry.type === "MultiPolygon"
  );
}

// A file is read once however many selections name it, so its regions are
// listed once too.
interface OpenRegionFile extends RegionInputFile {
  candidates: RegionFeature[];
}

function candidateList(candidates: readonly RegionFeature[]): string {
  return candidates.length === 0
    ? "none"
    : candidates.map(({ id }) => JSON.stringify(String(id))).join(", ");
}

function selectRegion(
  { collection, candidates }: OpenRegionFile,
  path: string,
  selectedId: string | undefined,
): RegionFeature {
  if (selectedId === undefined) {
    if (candidates.length === 1) {
      return candidates[0];
    }
    throw new CliError(
      candidates.length === 0
        ? `${path} has no region features`
        : `${path} has several region features; select one by id (candidates: ${candidateList(
            candidates,
          )})`,
      { exitCode: EXIT_USAGE },
    );
  }
  const selected = candidates.find(({ id }) => String(id) === selectedId);
  if (selected !== undefined) {
    return selected;
  }
  // The id may well name a feature that is simply not a region; saying
  // "unknown id" then sends the user hunting for a typo that isn't there.
  const other = collection.features.find(({ id }) => String(id) === selectedId);
  throw new CliError(
    other === undefined
      ? `unknown region id ${JSON.stringify(
          selectedId,
        )} for ${path} (candidates: ${candidateList(candidates)})`
      : `feature ${JSON.stringify(
          selectedId,
        )} in ${path} is a ${other.geometry.type}, not a region`,
    { exitCode: EXIT_USAGE },
  );
}

async function canonicalPathOf(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (error: unknown) {
    throw new CliError(`could not read ${path}`, { cause: error });
  }
}

async function openRegionFile(
  openFiles: Map<string, OpenRegionFile>,
  path: string,
  signal: AbortSignal,
): Promise<OpenRegionFile> {
  const canonicalPath = await canonicalPathOf(path);
  const opened = openFiles.get(canonicalPath);
  if (opened !== undefined) {
    return opened;
  }
  const collection = await readFeatureCollection(path, signal);
  const file: OpenRegionFile = {
    collection,
    candidates: collection.features.filter(isRegionFeature),
    selectedIds: new Set(),
  };
  openFiles.set(canonicalPath, file);
  return file;
}

export async function resolveRegionInputs(
  selections: readonly RegionSelection[],
  signal: AbortSignal,
): Promise<ResolvedRegionInputs> {
  const openFiles = new Map<string, OpenRegionFile>();
  const regions: RegionFeature[] = [];
  for (const { path, selectedId } of selections) {
    const file = await openRegionFile(openFiles, path, signal);
    const region = selectRegion(file, path, selectedId);
    const id = String(region.id);
    // Two selections of one region are not two inputs — an operation given
    // the same region twice has only been given one.
    if (file.selectedIds.has(id)) {
      throw new CliError(`region ${path}#${id} is selected more than once`, {
        exitCode: EXIT_USAGE,
      });
    }
    file.selectedIds.add(id);
    regions.push(region);
  }
  return {
    regions,
    files: [...openFiles.values()].map(({ collection, selectedIds }) => ({
      collection,
      selectedIds,
    })),
  };
}
