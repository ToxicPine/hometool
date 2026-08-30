import type { CommandDescriptor } from "@hometool/cli/command";
import type { Feature, FeatureCollection } from "geojson";
import { z } from "zod";
import {
  authedEnvHelp,
  clientFromEnv,
  exitCodesHelp,
  optionalAuthEnvSchema,
} from "../lib/env.ts";
import { flagOption } from "../lib/options.ts";
import {
  listSavedPerimeters,
  type SavedPerimeter,
} from "../lib/saved_perimeter.ts";
import { encoder } from "../lib/encoding.ts";

const argsSchema = z
  .object({
    options: z.strictObject({
      geojson: flagOption("geojson"),
    }),
    positionals: z.tuple([], {
      error: "perimeter-list does not take positional arguments",
    }),
  })
  .transform(({ options }) => ({ asGeoJson: options.geojson }));

function toFeatureCollection(
  perimeters: readonly SavedPerimeter[],
): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: perimeters.map(
      ({ name, partIds, updatedAt, perimeter }): Feature => ({
        type: "Feature",
        // names are unique per account, so they are the feature id that
        // --region <file>#<id> selects on the way back in
        id: name,
        properties: { name, partIds, updatedAt },
        geometry: perimeter,
      }),
    ),
  };
}

export const perimeterList = {
  description: "List your saved Rightmove search perimeters as GeoJSON",
  options: {
    geojson: {
      aliases: ["g"],
      value: "[true|false]",
      description: "Emit one FeatureCollection instead of an array of records",
    },
  },
  help: `Prints a JSON array of saved perimeters; each record carries name,
partIds, updatedAt and the perimeter as a GeoJSON Polygon or MultiPolygon.
Multi-part perimeters (stored on Rightmove as <name>/1, <name>/2, ...) are
reassembled into a single record.

Search inside one with:
  rightmove search --location saved-perimeter:<name>

--geojson emits a FeatureCollection keyed by perimeter name, with
name/partIds/updatedAt as feature properties. It round-trips: feed it
back as --region <file>#<name> to perimeter-create, search or search-map.

${authedEnvHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema: optionalAuthEnvSchema,
  async run({ args, env, signal, stdout }) {
    const perimeters = await listSavedPerimeters(clientFromEnv(env, signal));
    const output = args.asGeoJson
      ? toFeatureCollection(perimeters)
      : perimeters;
    await stdout.write(
      encoder.encode(JSON.stringify(output, null, 2) + "\n"),
    );
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof optionalAuthEnvSchema>;
