import type { CommandDescriptor } from "@hometool/cli/command";
import {
  type InputFeature,
  regionSelectionSchema,
  resolveRegionInputs,
} from "@hometool/geojson";
import type { Feature, FeatureCollection, Geometry, Point } from "geojson";
import { z } from "zod";
import { encoder, writeJson } from "@hometool/misc/encoding";
import { envHelp, envSchema, exitCodesHelp } from "../lib/env.ts";
import {
  hasAnyCategory,
  type PlaceRecord,
  pointsInBox,
  readRecord,
} from "../lib/index_format.ts";
import { loadIndex } from "../lib/load_index.ts";
import { toDegrees } from "../lib/grid.ts";
import { matchesCategory, topLevelCategory } from "../lib/category.ts";
import { commaListOption, stringOption } from "@hometool/misc/options";
import { contains, preparePolygon } from "../lib/polygon.ts";

const FEATURE_ID_PREFIX = "fsq:";

const argsSchema = z
  .object({
    options: z.strictObject({
      region: z.array(regionSelectionSchema).optional(),
      category: commaListOption("category"),
      index: stringOption("index"),
    }),
    positionals: z.tuple([z.string()], {
      error: "expected exactly one <output-file> argument",
    }),
  })
  .transform(({ options, positionals }, ctx) => {
    const regions = options.region ?? [];
    if (regions.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["options", "region"],
        message: "expected at least one --region (-r) option",
      });
      return z.NEVER;
    }
    return {
      regions,
      categories: options.category.map((value) => value.toLowerCase()),
      index: options.index,
      outputFile: positionals[0],
    };
  });

function placeToFeature(place: PlaceRecord): Feature<Point> {
  const type = topLevelCategory(place.categories);
  const { id: _id, latitude: _latitude, longitude: _longitude, ...rest } =
    place;
  return {
    type: "Feature",
    id: `${FEATURE_ID_PREFIX}${place.id}`,
    properties: { ...(type === undefined ? {} : { type }), ...rest },
    geometry: { type: "Point", coordinates: [place.longitude, place.latitude] },
  };
}

export const within = {
  description: "Find the places inside a region and add them to it as points",
  options: {
    region: {
      aliases: ["r"],
      value: "<path[#id]>",
      description: "Region file (repeatable; add #id if it has several)",
    },
    category: {
      value: "<path>",
      description:
        "Keep only places under this point in the category hierarchy (repeatable)",
    },
    index: {
      value: "<file>",
      description: "Read the index from here instead of the default location",
    },
  },
  help: `Arguments:
  <output-file>            Output GeoJSON file

Reads the index built by 'foursquare build' — never the parquet — so a query
costs no download and no rebuild. The region's bounding box selects whole
grid cells out of the index, then each candidate is tested against the
polygon itself, so the work is proportional to the places near the region
rather than to the size of the dataset.

Writes every feature of the input files plus one Point per place, keyed
${FEATURE_ID_PREFIX}<fsq_place_id>. Re-running over a previous output
replaces those points wholesale: places still in the index and the
filter are refreshed, and ones that no longer match are dropped.

--category names a place in Foursquare's hierarchy, and how much of the
path you give decides how coarse the filter is:

  --category "Dining and Drinking"        the whole branch
  --category "Dining and Drinking > Bar"  that subtree
  --category "Bar"                        any level named exactly Bar

Segments are matched whole and case-insensitively, so "Bar" never means
Barbershop and "Park" never means Parking. Repeat the option to widen the
match; 'foursquare categories' lists every label the index holds.

${envHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stdout, stderr }) {
    const { indexPath, index } = await loadIndex(args.index, env);
    const { files, regions } = await resolveRegionInputs(args.regions, signal);

    const wantedCategoryIds = args.categories.length === 0
      ? undefined
      : new Set(
        index.categories
          .map((label, id) => ({ label, id }))
          .filter(({ label }) =>
            args.categories.some((query) => matchesCategory(label, query))
          )
          .map(({ id }) => id),
      );
    if (wantedCategoryIds !== undefined && wantedCategoryIds.size === 0) {
      await stderr.write(
        encoder.encode(
          `error: no category in the index matches ${
            args.categories.join(", ")
          }\n`,
        ),
      );
      return 1;
    }

    const featuresById = new Map<string, InputFeature | Feature<Point>>();
    // Points from an earlier run are not seeded: the ones still matching
    // come back from this query, and the rest are stale — carrying them
    // forward would keep closed or re-filtered places on the map forever.
    const previousRunIds = new Set<string>();
    for (const file of files) {
      for (const feature of file.collection.features) {
        const id = String(feature.id);
        if (
          id.startsWith(FEATURE_ID_PREFIX) && feature.geometry.type === "Point"
        ) {
          previousRunIds.add(id);
          continue;
        }
        featuresById.set(id, feature);
      }
    }
    let candidates = 0;
    // by id, because regions may overlap and a place inside two of them is
    // still one place — and one feature in the output
    const foundPlaceIds = new Set<string>();
    for (const region of regions) {
      const polygon = preparePolygon(region.geometry);
      for (const span of pointsInBox(index, polygon.box)) {
        for (let i = span.start; i < span.end; i++) {
          candidates++;
          if (
            wantedCategoryIds !== undefined &&
            !hasAnyCategory(index, i, wantedCategoryIds)
          ) {
            continue;
          }
          if (
            !contains(
              polygon,
              toDegrees(index.longitudes[i]),
              toDegrees(index.latitudes[i]),
            )
          ) {
            continue;
          }
          const feature = placeToFeature(readRecord(index, i));
          featuresById.set(String(feature.id), feature);
          foundPlaceIds.add(String(feature.id));
        }
      }
    }
    const staleRemoved = [...previousRunIds]
      .filter((id) => !featuresById.has(id)).length;
    if (staleRemoved > 0) {
      await stderr.write(
        encoder.encode(
          `note: ${staleRemoved} point(s) from an earlier run no longer match and were removed\n`,
        ),
      );
    }
    const sourceMetadata = files.flatMap(({ collection }) => {
      const { type: _type, features: _features, ...metadata } = collection;
      // A previous run's output carries its own `sources`; re-emit those
      // entries rather than wrapping them one level deeper on every re-run.
      const { sources, ...rest } = metadata;
      const inherited = Array.isArray(sources) ? sources : [];
      return [...inherited, ...(Object.keys(rest).length === 0 ? [] : [rest])];
    });
    const output: FeatureCollection<Geometry> = {
      ...(sourceMetadata.length === 0 ? {} : { sources: sourceMetadata }),
      type: "FeatureCollection",
      features: [...featuresById.values()],
    };
    await Deno.writeTextFile(
      args.outputFile,
      JSON.stringify(output, null, 2) + "\n",
      { signal },
    );
    await writeJson(stdout, {
      index: indexPath,
      indexed: index.count,
      candidates,
      places: foundPlaceIds.size,
      regions: regions.length,
      outputFile: args.outputFile,
    });
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
