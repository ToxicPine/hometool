import type { Feature, FeatureCollection, Geometry } from "geojson";
import { CliError } from "@hometool/cli/error";
import type { InputFeatureCollection } from "@hometool/geojson";

/**
 * Every command promises unique feature ids in its output, so clashing
 * inputs are refused up front rather than silently merged.
 */
export function requireUniqueFeatureIds(
  collections: Iterable<InputFeatureCollection>,
): void {
  const seen = new Set<string>();
  for (const collection of collections) {
    for (const feature of collection.features) {
      const id = String(feature.id);
      if (seen.has(id)) {
        throw new CliError(
          `duplicate feature id ${JSON.stringify(id)} across input files`,
        );
      }
      seen.add(id);
    }
  }
}

/**
 * Collects the input collections' foreign members as `sources` entries so
 * no upstream information is lost. A previous run's own `sources` member is
 * re-emitted flat — never wrapped another level deeper on each re-run.
 */
export function collectSourceMetadata(
  collections: Iterable<InputFeatureCollection>,
): Record<string, unknown>[] {
  return [...collections].flatMap((collection) => {
    const { type: _type, features: _features, ...metadata } = collection;
    const { sources, ...rest } = metadata;
    const inherited = Array.isArray(sources)
      ? sources as Record<string, unknown>[]
      : [];
    return [...inherited, ...(Object.keys(rest).length === 0 ? [] : [rest])];
  });
}

/** The one way a command writes its result file. */
export async function writeFeatureCollection(
  path: string,
  sources: readonly Record<string, unknown>[],
  features: readonly Feature<Geometry>[],
  signal: AbortSignal,
): Promise<void> {
  const output: FeatureCollection<Geometry> = {
    ...(sources.length === 0 ? {} : { sources }),
    type: "FeatureCollection",
    features: [...features],
  };
  await Deno.writeTextFile(
    path,
    JSON.stringify(output, null, 2) + "\n",
    { signal },
  );
}
