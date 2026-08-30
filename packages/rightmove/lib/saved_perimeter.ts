import { retry, RetryError } from "@std/async/retry";
import type { MultiPolygon, Polygon } from "geojson";
import { z } from "zod";
import { stringOption } from "@hometool/misc/options";
import {
  createDrawnArea,
  deleteDrawnArea,
  type DrawnArea,
  listDrawnAreas,
  renameDrawnArea,
} from "./drawn_area_api.ts";
import { EXIT_USAGE } from "@hometool/cli/error";
import {
  EXIT_NOT_FOUND,
  type RightmoveClient,
  RightmoveError,
} from "./http.ts";
import { polylinesToPerimeter } from "./perimeter.ts";

// One named region, stored as one drawn area per polygon — "lakes" alone, or
// "lakes/1", "lakes/2", … when disjoint — and reassembled so callers see only
// the whole.

export const PART_SEPARATOR = "/";

export interface SavedPerimeter {
  name: string;
  partIds: number[];
  updatedAt: string;
  perimeter: Polygon | MultiPolygon;
}

export function partName(name: string, index: number, total: number): string {
  return total === 1 ? name : `${name}${PART_SEPARATOR}${index + 1}`;
}

export function splitPartName(
  wireName: string,
): { name: string; part: number | null } {
  const separator = wireName.lastIndexOf(PART_SEPARATOR);
  if (separator > 0) {
    const suffix = wireName.slice(separator + 1);
    if (/^\d+$/.test(suffix)) {
      return { name: wireName.slice(0, separator), part: Number(suffix) };
    }
  }
  return { name: wireName, part: null };
}

/**
 * A perimeter-name option: at most one value, validated in place so its
 * issues land under the command's options path with no per-command plumbing.
 */
export function perimeterNameOption(flag: string) {
  return stringOption(flag).pipe(perimeterNameSchema(flag).optional());
}

export function perimeterNameSchema(flag: string) {
  return z
    .string()
    .min(1, { error: `option --${flag} must not be empty` })
    .refine((name) => !name.includes(PART_SEPARATOR), {
      error:
        `option --${flag} must not contain "${PART_SEPARATOR}" (reserved for perimeter parts)`,
    })
    .refine((name) => !/^\d+$/.test(name), {
      error:
        `option --${flag} must not be purely numeric (saved-perimeter:<digits> means an id)`,
    });
}

export function assembleSavedPerimeters(
  areas: readonly DrawnArea[],
): SavedPerimeter[] {
  const groups = new Map<string, { area: DrawnArea; part: number | null }[]>();
  for (const area of areas) {
    const { name, part } = splitPartName(area.name);
    const parts = groups.get(name) ?? [];
    parts.push({ area, part });
    groups.set(name, parts);
  }
  return [...groups.entries()].map(([name, parts]) => {
    parts.sort((a, b) => (a.part ?? 0) - (b.part ?? 0));
    return {
      name,
      partIds: parts.map(({ area }) => area.id),
      updatedAt: new Date(
        Math.max(...parts.map(({ area }) => area.updateTimestamp)) * 1000,
      ).toISOString(),
      perimeter: polylinesToPerimeter(
        parts.flatMap(({ area }) => area.polygons),
      ),
    };
  });
}

export async function listSavedPerimeters(
  client: RightmoveClient,
): Promise<SavedPerimeter[]> {
  return assembleSavedPerimeters(await listDrawnAreas(client));
}

export function findSavedPerimeter(
  perimeters: readonly SavedPerimeter[],
  name: string,
): SavedPerimeter | undefined {
  return perimeters.find((candidate) => candidate.name === name);
}

export function requireSavedPerimeter(
  perimeters: readonly SavedPerimeter[],
  name: string,
): SavedPerimeter {
  const perimeter = findSavedPerimeter(perimeters, name);
  if (perimeter === undefined) {
    throw new RightmoveError(`no saved perimeter named "${name}"`, {
      exitCode: EXIT_NOT_FOUND,
    });
  }
  return perimeter;
}

/** Names are the account's keys, so every command that mints one asks first. */
export function requireNameAvailable(
  perimeters: readonly SavedPerimeter[],
  name: string,
): void {
  if (findSavedPerimeter(perimeters, name) !== undefined) {
    throw new RightmoveError(
      `a saved perimeter named "${name}" already exists (pick another name, or remove it first with perimeter-delete)`,
      { exitCode: EXIT_USAGE },
    );
  }
}

export async function createSavedPerimeter(
  client: RightmoveClient,
  name: string,
  polylines: readonly string[],
): Promise<number[]> {
  const partIds: number[] = [];
  for (const [index, polyline] of polylines.entries()) {
    partIds.push(
      await createDrawnArea(
        client,
        partName(name, index, polylines.length),
        [polyline],
      ),
    );
  }
  return partIds;
}

export async function renameSavedPerimeter(
  client: RightmoveClient,
  perimeter: SavedPerimeter,
  newName: string,
): Promise<void> {
  for (const [index, id] of perimeter.partIds.entries()) {
    await renameDrawnArea(
      client,
      id,
      partName(newName, index, perimeter.partIds.length),
    );
  }
}

export async function deleteSavedPerimeter(
  client: RightmoveClient,
  perimeter: SavedPerimeter,
): Promise<void> {
  for (const id of perimeter.partIds) {
    await deleteDrawnArea(client, id);
  }
}

/**
 * What the account showed after a write. One shape whatever happened, so a
 * caller reads `visibility` instead of guessing from which keys are present,
 * and `partIds` is what the listing actually held — compare it against
 * `expectedParts` before assuming the write landed whole.
 */
export interface SavedPerimeterReadBack {
  name: string;
  visibility: "visible" | "partial" | "not-yet-visible";
  expectedParts: number;
  partIds: number[];
  updatedAt: string | null;
  perimeter: Polygon | MultiPolygon | null;
}

/** What one look at the account amounts to: the retry loop's verdict. */
export function describeReadBack(
  name: string,
  expectedParts: number,
  seen: SavedPerimeter | undefined,
): SavedPerimeterReadBack {
  if (seen === undefined) {
    return {
      name,
      visibility: "not-yet-visible",
      expectedParts,
      partIds: [],
      updatedAt: null,
      perimeter: null,
    };
  }
  return {
    name: seen.name,
    visibility: seen.partIds.length < expectedParts ? "partial" : "visible",
    expectedParts,
    partIds: seen.partIds,
    updatedAt: seen.updatedAt,
    perimeter: seen.perimeter,
  };
}

/** The line stderr needs when a write has not come back whole, if any. */
export function readBackNote(
  readBack: SavedPerimeterReadBack,
): string | undefined {
  const { name, visibility, expectedParts, partIds } = readBack;
  if (visibility === "visible") {
    return undefined;
  }
  const seen = visibility === "partial"
    ? `is showing ${partIds.length} of ${expectedParts} parts`
    : "is not in the saved-areas listing yet";
  return `note: "${name}" ${seen}; Rightmove serves that listing stale for up to a minute after a write — run perimeter-list in a moment, and delete any stray parts it shows\n`;
}

class PerimeterNotWholeYet extends Error {}

// The drawn-areas listing is served stale for tens of seconds after a write.
// Jitter is off deliberately: this waits out one account's cache rather than
// spreading load, so the full backoff is the point.
export async function readBackSavedPerimeter(
  client: RightmoveClient,
  name: string,
  expectedParts: number,
): Promise<SavedPerimeterReadBack> {
  let latest = describeReadBack(name, expectedParts, undefined);
  try {
    return await retry(async () => {
      latest = describeReadBack(
        name,
        expectedParts,
        findSavedPerimeter(await listSavedPerimeters(client), name),
      );
      if (latest.visibility !== "visible") {
        throw new PerimeterNotWholeYet();
      }
      return latest;
    }, {
      maxAttempts: 5,
      minTimeout: 1500,
      multiplier: 2,
      jitter: 0,
      signal: client.signal,
      // An expired cookie must not cost 22s of retries before surfacing.
      isRetriable: (error) => error instanceof PerimeterNotWholeYet,
    });
  } catch (error) {
    if (error instanceof RetryError) {
      return latest;
    }
    throw error;
  }
}
