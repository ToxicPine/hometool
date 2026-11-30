import type { CommandDescriptor } from "@hometool/cli/command";
import { z } from "zod";
import { downloadPlaces, placesEnvSchema } from "../lib/places_download.ts";
import { exitCodesHelp } from "../lib/env.ts";
import { countriesOption } from "../lib/options.ts";

const argsSchema = z
  .object({
    options: z.strictObject({ country: countriesOption }),
    positionals: z.tuple([z.string().min(1)], {
      error: "expected exactly one <output-file> argument",
    }),
  })
  .transform(({ options, positionals }) => ({
    countries: options.country,
    outputFile: positionals[0],
  }));

export const download = {
  description: "Download FSQ OS Places for one or more countries as Parquet",
  options: {
    country: {
      aliases: ["c"],
      value: "<iso2>",
      description: "Download this country (repeatable), e.g. GB",
    },
  },
  help: `Arguments:
  <output-file>            Destination Parquet file

Queries the FSQ OS Places Iceberg catalog and writes one Parquet file containing
only the requested countries and the columns used by 'foursquare build'. This
is the bulk POI dataset, not the Foursquare Studio Data API or the paginated
Places Search API.

The embedded DuckDB Node API performs the remote Iceberg scan and Parquet
export; no DuckDB executable or subprocess is required.

Environment:
  FOURSQUARE_PLACES_TOKEN  Places Portal catalog token (required)

${exitCodesHelp}`,
  argsSchema,
  envSchema: placesEnvSchema,
  async run({ args, env, signal }) {
    await downloadPlaces({ ...args, token: env.token, signal });
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof placesEnvSchema>;
