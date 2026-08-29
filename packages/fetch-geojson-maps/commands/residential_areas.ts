import union from "@turf/union";
import type { CommandDescriptor } from "@hometool/cli/command";
import type {
  Feature,
  FeatureCollection,
  MultiPolygon,
  Polygon,
} from "geojson";
import osmtogeojson from "osmtogeojson";
import { z } from "zod";

const encoder = new TextEncoder();
const cityOptionSchema = z.array(z.string()).optional();

const argsSchema = z
  .object({
    options: z.strictObject({
      city: cityOptionSchema,
    }),
    positionals: z.tuple([z.string()], {
      error: "expected exactly one <output-file> argument",
    }),
  })
  .transform(({ options, positionals }, ctx) => {
    const cities = options.city ?? [];
    if (cities.length !== 1) {
      ctx.addIssue({
        code: "custom",
        path: ["options", "city"],
        message: cities.length === 0
          ? "missing required option --city"
          : "option --city (-c) may only be given once",
      });
      return z.NEVER;
    }
    return { city: cities[0], outputFile: positionals[0] };
  })
  .pipe(z.object({
    city: z.string().toLowerCase().pipe(
      z.literal("london").transform((): "London" => "London"),
    ),
    outputFile: z.string(),
  }));

const envSchema = z.object({
  OVERPASS_API_URL: z.url().default("https://overpass-api.de/api/interpreter"),
});

const ringSchema = z.array(z.tuple([z.number(), z.number()]));

const areaSchema = z.union([
  z.object({ type: z.literal("Polygon"), coordinates: z.array(ringSchema) }),
  z.object({
    type: z.literal("MultiPolygon"),
    coordinates: z.array(z.array(ringSchema)),
  }),
]);

// area 3600175342 = Greater London (OSM relation 175342)
const query = `[out:json][timeout:180];
area(id:3600175342)->.city;
(
  way["landuse"="residential"](area.city);
  relation["landuse"="residential"](area.city);
);
out geom;`;

export const residentialAreas = {
  description:
    "Extract residential land-use areas from OpenStreetMap as GeoJSON",
  options: {
    city: {
      aliases: ["c"],
      value: "<city>",
      description: "City to extract (only London is supported)",
    },
  },
  help: `Arguments:
  <output-file>      Path of the GeoJSON file to write

Environment:
  OVERPASS_API_URL   Overpass endpoint (default: https://overpass-api.de/api/interpreter)`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stderr }) {
    let response: Response;
    for (let attempt = 1;; attempt++) {
      response = await fetch(env.OVERPASS_API_URL, {
        method: "POST",
        headers: {
          "user-agent":
            "fetch-geojson-maps/0.1 (+https://github.com/ToxicPine/hometool)",
        },
        body: new URLSearchParams({ data: query }),
        signal,
      });
      if (
        response.ok || attempt === 3 ||
        ![429, 502, 503, 504].includes(response.status)
      ) {
        break;
      }
      await response.body?.cancel();
      const retryAfter = Number(response.headers.get("retry-after"));
      const seconds = retryAfter > 0 ? Math.min(retryAfter, 60) : 2 ** attempt;
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, seconds * 1000);
        signal.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(signal.reason);
        }, { once: true });
      });
    }
    if (!response.ok) {
      await stderr.write(
        encoder.encode(
          `error: Overpass request failed: ${response.status} ${response.statusText}\n`,
        ),
      );
      return 1;
    }
    const areas = z.array(areaSchema).safeParse(
      osmtogeojson(await response.json())
        .features.map((feature) => feature.geometry)
        .filter((geometry) =>
          geometry.type === "Polygon" || geometry.type === "MultiPolygon"
        ),
    );
    if (!areas.success) {
      await stderr.write(
        encoder.encode("error: Overpass returned malformed polygon geometry\n"),
      );
      return 1;
    }
    if (areas.data.length === 0) {
      await stderr.write(
        encoder.encode(`error: no residential areas found for ${args.city}\n`),
      );
      return 1;
    }
    const areaFeatures: Feature<Polygon | MultiPolygon>[] = areas.data.map((
      geometry,
    ) => ({
      type: "Feature",
      properties: {},
      geometry,
    }));
    const dissolved = areaFeatures.length === 1 ? areaFeatures[0] : union({
      type: "FeatureCollection",
      features: areaFeatures,
    });
    if (dissolved === null) {
      await stderr.write(
        encoder.encode(`error: no residential areas found for ${args.city}\n`),
      );
      return 1;
    }
    const collection: FeatureCollection<
      MultiPolygon,
      { city: typeof args.city; attribution: string }
    > = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          id: Array.from(
            crypto.getRandomValues(new Uint8Array(6)),
            (byte) => byte.toString(16).padStart(2, "0"),
          ).join(""),
          properties: {
            city: args.city,
            attribution:
              "Data © OpenStreetMap contributors, ODbL 1.0. https://www.openstreetmap.org/copyright",
          },
          geometry: {
            type: "MultiPolygon",
            coordinates: dissolved.geometry.type === "Polygon"
              ? [dissolved.geometry.coordinates]
              : dissolved.geometry.coordinates,
          },
        },
      ],
    };
    await Deno.writeTextFile(
      args.outputFile,
      JSON.stringify(collection, null, 2) + "\n",
      { signal },
    );
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
