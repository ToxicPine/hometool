import type { Fetch } from "@hometool/misc/fetch";
import union from "@turf/union";
import type { CommandDescriptor } from "@hometool/cli/command";
import { CliError, retryMetadata } from "@hometool/cli/error";
import {
  parseUnkeyedFeatureCollection,
  writeFeatureCollection,
} from "@hometool/geojson";
import { repeatableOption } from "@hometool/misc/options";
import type { Feature, MultiPolygon, Polygon } from "geojson";
import { z } from "zod";
import { exitCodesHelp } from "../lib/env.ts";

export const POSTCODE_POLYGONS_COMMIT =
  "660f1d1d54a0524731a0ec688d63a3d913508ca3";
const REPOSITORY = "https://github.com/missinglink/uk-postcode-polygons";
const RAW_BASE = `https://raw.githubusercontent.com/missinglink/uk-postcode-polygons/${POSTCODE_POLYGONS_COMMIT}/geojson`;

interface Selector {
  code: string;
  area: string;
  isArea: boolean;
}

const selectorSchema = z
  .string()
  .trim()
  .toUpperCase()
  .transform((code, ctx): Selector => {
    const match = /^([A-Z]{1,2})([0-9][0-9A-Z]?)?$/.exec(code);
    if (match === null) {
      ctx.addIssue({
        code: "custom",
        message: `must be a UK postcode area or district such as HA, HA1 or EC1A; got ${JSON.stringify(
          code,
        )}`,
      });
      return z.NEVER;
    }
    return { code, area: match[1], isArea: match[2] === undefined };
  });

const postcodeOption = repeatableOption("postcode").pipe(
  z
    .array(selectorSchema)
    .min(1, {
      error: "expected at least one --postcode (-p) option",
    })
    .superRefine((selectors, ctx) => {
      const seen = new Set<string>();
      selectors.forEach(({ code }, index) => {
        if (seen.has(code)) {
          ctx.addIssue({
            code: "custom",
            path: [index],
            message: `postcode selector ${JSON.stringify(
              code,
            )} is given more than once`,
          });
        }
        seen.add(code);
      });
    }),
);

const argsSchema = z
  .object({
    options: z.strictObject({ postcode: postcodeOption }),
    positionals: z.tuple([z.string().min(1)], {
      error: "expected exactly one <output-file> argument",
    }),
  })
  .transform(({ options, positionals }) => ({
    selectors: options.postcode,
    outputFile: positionals[0],
  }));

const envSchema = z.object({});
type AreaFeature = Feature<Polygon | MultiPolygon>;
type Districts = Map<string, AreaFeature>;

function parseArea(document: unknown, area: string): Districts {
  const collection = parseUnkeyedFeatureCollection(
    document,
    `${area}.geojson at ${POSTCODE_POLYGONS_COMMIT}`,
  );
  const districts: Districts = new Map();
  for (const [index, feature] of collection.features.entries()) {
    const name = feature.properties?.name;
    if (
      typeof name !== "string" ||
      /^([A-Z]{1,2})[0-9][0-9A-Z]?$/.exec(name)?.[1] !== area ||
      (feature.geometry?.type !== "Polygon" &&
        feature.geometry?.type !== "MultiPolygon")
    ) {
      throw new CliError(
        `invalid district feature ${index} in the pinned ${area}.geojson`,
      );
    }
    if (districts.has(name)) {
      throw new CliError(
        `duplicate district ${name} in the pinned ${area}.geojson`,
      );
    }
    districts.set(name, feature as AreaFeature);
  }
  if (districts.size === 0) {
    throw new CliError(`the pinned ${area}.geojson contains no districts`);
  }
  return districts;
}

async function fetchArea(
  area: string,
  signal: AbortSignal,
  fetcher: Fetch,
): Promise<Districts> {
  let response: Response;
  try {
    response = await fetcher(`${RAW_BASE}/${area}.geojson`, {
      headers: { accept: "application/geo+json, application/json" },
      signal,
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new CliError(`could not fetch postcode area ${area}`, {
      cause: error,
    });
  }
  if (!response.ok) {
    const metadata = retryMetadata(response);
    await response.body?.cancel();
    throw new CliError(
      response.status === 404
        ? `postcode area ${area} is not present in the pinned source`
        : `postcode area ${area} request failed with status ${response.status}`,
      metadata,
    );
  }
  try {
    return parseArea(await response.json(), area);
  } catch (error) {
    if (error instanceof CliError) throw error;
    throw new CliError(`the pinned source returned invalid JSON for ${area}`, {
      cause: error,
    });
  }
}

function districtFeature(
  districts: Districts,
  selector: Selector,
): AreaFeature {
  const feature = districts.get(selector.code);
  if (feature === undefined) {
    throw new CliError(
      `postcode district ${selector.code} is not present in the pinned source`,
    );
  }
  return {
    ...feature,
    id: selector.code,
    properties: { ...feature.properties, postcodeArea: selector.area },
  };
}

function areaFeature(districts: Districts, area: string): AreaFeature {
  const names = [...districts.keys()];
  const dissolved =
    names.length === 1
      ? districts.get(names[0])!
      : union({ type: "FeatureCollection", features: [...districts.values()] });
  if (dissolved === null) {
    throw new CliError(`could not aggregate postcode area ${area}`);
  }
  return {
    type: "Feature",
    id: area,
    properties: {
      name: area,
      description: `${area} postcode area`,
      postcodeArea: area,
      postcodeDistricts: names,
    },
    geometry: dissolved.geometry,
  };
}

export function createPostcodesCommand(fetcher: Fetch = fetch) {
  return {
    description: "Fetch UK postcode area or district polygons as GeoJSON",
    options: {
      postcode: {
        aliases: ["p"],
        value: "<area-or-district>",
        description: "Postcode area or district (repeatable)",
      },
    },
    help: `Arguments:
  <output-file>             Output GeoJSON file

Fetches the GeoJSON committed to missinglink/uk-postcode-polygons at fixed
commit ${POSTCODE_POLYGONS_COMMIT}. The source has one file per postcode area
and one feature per district.

Selecting an area such as HA dissolves its districts into one feature with id
HA. Selecting districts such as HA1 and HA2 keeps two features with those ids.
Full postcodes and postcode sectors are not available from this source.

Examples:
  geojson-sources postcodes -p HA ha.geojson
  geojson-sources postcodes -p HA1 -p HA2 harrow.geojson

Data © Wikipedia contributors, CC BY-SA 3.0.

${exitCodesHelp}`,
    argsSchema,
    envSchema,
    async run({ args, signal }) {
      const areas = [...new Set(args.selectors.map(({ area }) => area))];
      const fetched = new Map(
        await Promise.all(
          areas.map(
            async (area) =>
              [area, await fetchArea(area, signal, fetcher)] as const,
          ),
        ),
      );
      const features = args.selectors.map((selector) =>
        selector.isArea
          ? areaFeature(fetched.get(selector.area)!, selector.area)
          : districtFeature(fetched.get(selector.area)!, selector),
      );
      await writeFeatureCollection(
        args.outputFile,
        [
          {
            name: "missinglink/uk-postcode-polygons",
            repository: REPOSITORY,
            commit: POSTCODE_POLYGONS_COMMIT,
            license: "CC BY-SA 3.0",
            attribution: "Data © Wikipedia contributors",
          },
        ],
        features,
        signal,
      );
      return 0;
    },
  } satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
}

export const postcodes = createPostcodesCommand();
