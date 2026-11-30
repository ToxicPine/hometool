import type { Fetch } from "@hometool/misc/fetch";
import union from "@turf/union";
import { retry, RetryError, type RetryOptions } from "@hometool/misc/retry";
import type { CommandDescriptor } from "@hometool/cli/command";
import { CliError, retryMetadata } from "@hometool/cli/error";
import { writeFeatureCollection } from "@hometool/geojson";
import { stringOption } from "@hometool/misc/options";
import type { Feature, MultiPolygon, Polygon } from "geojson";
import osmtogeojson from "osmtogeojson";
import { z } from "zod";
import { exitCodesHelp } from "../lib/env.ts";

const cityOption = stringOption("city")
  .pipe(z.string({ error: "missing required option --city (-c)" }))
  .transform((city) => city.toLowerCase())
  .pipe(
    z
      .literal("london", { error: "only London is currently supported" })
      .transform((): "London" => "London"),
  );

const argsSchema = z
  .object({
    options: z.strictObject({ city: cityOption }),
    positionals: z.tuple([z.string().min(1)], {
      error: "expected exactly one <output-file> argument",
    }),
  })
  .transform(({ options, positionals }) => ({
    city: options.city,
    outputFile: positionals[0],
  }));

const envSchema = z.object({
  OVERPASS_API_URL: z
    .url({ protocol: /^https?$/ })
    .default("https://overpass-api.de/api/interpreter"),
});

// Greater London is OSM relation 175342, hence Overpass area 3600175342.
const query = `[out:json][timeout:180];
area(id:3600175342)->.city;
(
  way["landuse"="residential"](area.city);
  relation["landuse"="residential"](area.city);
);
out geom;`;

class RetryableOverpassError extends Error {
  constructor(readonly cliError: CliError) {
    super(cliError.message, { cause: cliError });
  }
}

async function requestOverpass(
  url: string,
  signal: AbortSignal,
  fetcher: Fetch,
  retryOptions: RetryOptions,
): Promise<Response> {
  try {
    return await retry(
      async () => {
        let response: Response;
        try {
          response = await fetcher(url, {
            method: "POST",
            headers: {
              "user-agent":
                "geojson-sources/0.1 (+https://github.com/ToxicPine/hometool)",
            },
            body: new URLSearchParams({ data: query }),
            signal,
          });
        } catch (error) {
          if (signal.aborted) throw error;
          throw new RetryableOverpassError(
            new CliError(`could not reach the Overpass API at ${url}`, {
              cause: error,
              retryAfter: null,
            }),
          );
        }
        if (![429, 502, 503, 504].includes(response.status)) return response;

        const status = response.status;
        const metadata = retryMetadata(response);
        await response.body?.cancel();
        throw new RetryableOverpassError(
          new CliError(`Overpass request failed with status ${status}`, {
            ...metadata,
            retryAfter: metadata.retryAfter ?? null,
          }),
        );
      },
      {
        maxAttempts: 3,
        minTimeout: 2_000,
        multiplier: 2,
        ...retryOptions,
        signal,
        isRetriable: (error) => error instanceof RetryableOverpassError,
      },
    );
  } catch (error) {
    if (
      error instanceof RetryError &&
      error.cause instanceof RetryableOverpassError
    ) {
      throw error.cause.cliError;
    }
    throw error;
  }
}

function isAreaFeature(
  feature: Feature,
): feature is Feature<Polygon | MultiPolygon> {
  return (
    feature.geometry?.type === "Polygon" ||
    feature.geometry?.type === "MultiPolygon"
  );
}

export function createResidentialCommand(
  fetcher: Fetch = fetch,
  retryOptions: RetryOptions = {},
) {
  return {
    description: "Extract London residential land use from OpenStreetMap",
    options: {
      city: {
        aliases: ["c"],
        value: "<city>",
        description: "City to extract (only London is supported)",
      },
    },
    help: `Arguments:
  <output-file>      Output GeoJSON file

Environment:
  OVERPASS_API_URL   Overpass endpoint (default: https://overpass-api.de/api/interpreter)

${exitCodesHelp}`,
    argsSchema,
    envSchema,
    async run({ args, env, signal }) {
      const response = await requestOverpass(
        env.OVERPASS_API_URL,
        signal,
        fetcher,
        retryOptions,
      );
      if (!response.ok) {
        const metadata = retryMetadata(response);
        await response.body?.cancel();
        throw new CliError(
          `Overpass request failed with status ${response.status}`,
          metadata,
        );
      }
      let converted: ReturnType<typeof osmtogeojson>;
      try {
        converted = osmtogeojson(await response.json());
      } catch (error) {
        throw new CliError(
          "could not convert the Overpass response to GeoJSON",
          {
            cause: error,
          },
        );
      }
      const areas = converted.features.filter(isAreaFeature);
      if (areas.length === 0) {
        throw new CliError(`no residential areas found for ${args.city}`);
      }
      const dissolved =
        areas.length === 1
          ? areas[0]
          : union({ type: "FeatureCollection", features: areas });
      if (dissolved === null) {
        throw new CliError(`no residential areas found for ${args.city}`);
      }
      await writeFeatureCollection(
        args.outputFile,
        [
          {
            name: "OpenStreetMap",
            url: "https://www.openstreetmap.org/copyright",
            license: "ODbL 1.0",
            attribution: "Data © OpenStreetMap contributors",
          },
        ],
        [
          {
            type: "Feature",
            id: "osm:landuse:residential:london",
            properties: {
              city: args.city,
              description: "OpenStreetMap residential land-use areas",
            },
            geometry: dissolved.geometry,
          },
        ],
        signal,
      );
      return 0;
    },
  } satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
}

export const residential = createResidentialCommand();
