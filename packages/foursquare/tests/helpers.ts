import {
  buildIndex,
  encodeIndex,
  type PlaceRecord,
} from "../lib/index_format.ts";

/** Runs a test body against a temp directory, removed afterwards. */
export async function withTempDir(
  body: (dir: string) => Promise<void>,
): Promise<void> {
  const dir = await Deno.makeTempDir();
  try {
    await body(dir);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

/** An index file on disk, as 'foursquare build' would have left it. */
export async function writeIndex(
  dir: string,
  records: readonly PlaceRecord[],
  name = "places.idx",
): Promise<string> {
  const path = `${dir}/${name}`;
  await Deno.writeFile(
    path,
    encodeIndex(buildIndex(records, ["GB"], "2026-08-30T00:00:00.000Z")),
  );
  return path;
}

export async function writeCollection(
  dir: string,
  name: string,
  features: unknown[],
  metadata: Record<string, unknown> = {},
): Promise<string> {
  const path = `${dir}/${name}`;
  await Deno.writeTextFile(
    path,
    JSON.stringify({ ...metadata, type: "FeatureCollection", features }),
  );
  return path;
}

/** A square region of `size` degrees with its south-west corner at west/south. */
export function square(
  id: string,
  west: number,
  south: number,
  size: number,
): unknown {
  return {
    type: "Feature",
    id,
    properties: {},
    geometry: {
      type: "Polygon",
      coordinates: [[
        [west, south],
        [west + size, south],
        [west + size, south + size],
        [west, south + size],
        [west, south],
      ]],
    },
  };
}
