import { rm, writeFile } from "node:fs/promises";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import type { Feature, Point, Polygon } from "geojson";

/** Runs a test body against a temp directory, removed afterwards. */
export async function withTempDir(
  body: (dir: string) => Promise<void>,
): Promise<void> {
  const dir = await mkdtemp(`${tmpdir()}/${"hometool-"}`);
  try {
    await body(dir);
  } finally {
    await rm(dir, { recursive: true });
  }
}

export async function writeCollection(
  dir: string,
  name: string,
  features: unknown[],
  metadata: Record<string, unknown> = {},
): Promise<string> {
  const path = `${dir}/${name}`;
  await writeFile(
    path,
    JSON.stringify({ ...metadata, type: "FeatureCollection", features }),
  );
  return path;
}

export function point(
  id: string | number | undefined,
  coordinates: number[] = [0, 0],
): Feature<Point> & { id: string | number | undefined } {
  return {
    type: "Feature",
    id,
    properties: {},
    geometry: { type: "Point", coordinates },
  };
}

export function square(
  id: string | number,
  west = 0,
  south = 0,
  size = 1,
  extra: Record<string, unknown> = {},
): Feature<Polygon> & { id: string | number } {
  return {
    type: "Feature",
    id,
    properties: {},
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [west, south],
          [west + size, south],
          [west + size, south + size],
          [west, south + size],
          [west, south],
        ],
      ],
    },
    ...extra,
  };
}

export const signal = new AbortController().signal;
