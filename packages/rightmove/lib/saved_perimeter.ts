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
  return stringOption(flag).superRefine((name, ctx) => {
    if (name === undefined) {
      return;
    }
    const parsed = perimeterNameSchema(flag).safeParse(name);
    for (const issue of parsed.success ? [] : parsed.error.issues) {
      ctx.addIssue({ code: "custom", message: issue.message });
    }
  });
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

class PerimeterNotVisibleYet extends Error {}

// The drawn-areas listing is served stale for tens of seconds after a write.
// Jitter is off deliberately: this waits out one account's cache rather than
// spreading load, so the full backoff is the point.
export async function findSavedPerimeterAfterWrite(
  client: RightmoveClient,
  name: string,
  expectedParts: number,
): Promise<SavedPerimeter | undefined> {
  let lastSeen: SavedPerimeter | undefined;
  try {
    return await retry(async () => {
      lastSeen = findSavedPerimeter(await listSavedPerimeters(client), name);
      if (lastSeen === undefined || lastSeen.partIds.length < expectedParts) {
        throw new PerimeterNotVisibleYet();
      }
      return lastSeen;
    }, {
      maxAttempts: 5,
      minTimeout: 1500,
      multiplier: 2,
      jitter: 0,
      signal: client.signal,
      // An expired cookie must not cost 22s of retries before surfacing.
      isRetriable: (error) => error instanceof PerimeterNotVisibleYet,
    });
  } catch (error) {
    if (error instanceof RetryError) {
      return lastSeen;
    }
    throw error;
  }
}
