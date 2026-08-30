import type { CommandDescriptor } from "@hometool/cli/command";
import { dirname } from "@std/path";
import { z } from "zod";
import { encoder } from "@hometool/misc/encoding";
import {
  envHelp,
  envSchema,
  exitCodesHelp,
  NO_INDEX_LOCATION,
} from "../lib/env.ts";
import {
  buildIndex,
  encodeIndex,
  type PlaceRecord,
} from "../lib/index_format.ts";
import { readPlaces } from "../lib/ingest.ts";
import {
  commaListOption,
  flagOption,
  repeatableOption,
  stringOption,
} from "@hometool/misc/options";

const argsSchema = z
  .object({
    options: z.strictObject({
      input: repeatableOption("input"),
      country: commaListOption("country"),
      index: stringOption("index"),
      "include-closed": flagOption("include-closed"),
    }),
    positionals: z.tuple([], {
      error: "build does not take positional arguments",
    }),
  })
  .transform(({ options }, ctx) => {
    if (options.input.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["options", "input"],
        message: "expected at least one --input (-i) parquet file",
      });
      return z.NEVER;
    }
    if (options.country.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["options", "country"],
        message: "expected at least one --country (-c), e.g. GB",
      });
      return z.NEVER;
    }
    const countries = options.country.map((code) => code.toUpperCase());
    const malformed = countries.find((code) => !/^[A-Z]{2}$/.test(code));
    if (malformed !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["options", "country"],
        message: `country must be a two-letter ISO code, got "${malformed}"`,
      });
      return z.NEVER;
    }
    return {
      inputs: options.input,
      countries,
      index: options.index,
      includeClosed: options["include-closed"],
    };
  });

export const build = {
  description: "Build the local place index from Foursquare OS Places parquet",
  options: {
    input: {
      aliases: ["i"],
      value: "<file>",
      description: "Source parquet file (repeatable)",
    },
    country: {
      aliases: ["c"],
      value: "<iso2>",
      description: "Keep only places in this country (repeatable), e.g. GB",
    },
    index: {
      value: "<file>",
      description: "Write the index here instead of the default location",
    },
    "include-closed": {
      value: "[true|false]",
      description: "Keep places Foursquare has marked as closed",
    },
  },
  help: `Reads the parquet files, keeps the requested countries, and writes one
packed index sorted by location. Run it once per data refresh: the other
commands never rebuild it, so a query can never turn into a download.

Get the source data first — it is ~10.6 GB of parquet across 25 files,
Apache 2.0, at s3://fsq-os-places-us-east-1/release/dt=.../places/parquet
(also mirrored on Hugging Face). Only the columns this index carries are
read, so the untouched ones — including the WKB geometry — never leave

${envHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stdout, stderr }) {
    const indexPath = args.index ?? env.defaultIndexPath;
    if (indexPath === undefined) {
      await stderr.write(encoder.encode(`error: ${NO_INDEX_LOCATION}\n`));
      return 1;
    }
    const countries = new Set(args.countries);
    const records: PlaceRecord[] = [];
    for (const input of args.inputs) {
      if (signal.aborted) {
        throw signal.reason;
      }
      const kept = await readPlaces(input, {
        countries,
        includeClosed: args.includeClosed,
        signal,
      });
      await stderr.write(
        encoder.encode(`${input}: kept ${kept.length}\n`),
      );
      // pushed one at a time: spreading a country's worth of places as
      // arguments overflows the call stack
      for (const place of kept) {
        records.push(place);
      }
    }
    if (records.length === 0) {
      await stderr.write(
        encoder.encode(
          `error: no places matched ${args.countries.join(", ")}\n`,
        ),
      );
      return 1;
    }
    const index = buildIndex(records, args.countries, new Date().toISOString());
    const bytes = encodeIndex(index);
    await Deno.mkdir(dirname(indexPath), { recursive: true });
    await Deno.writeFile(indexPath, bytes, { signal });
    await stdout.write(
      encoder.encode(
        JSON.stringify(
          {
            index: indexPath,
            places: index.count,
            countries: index.countries,
            categories: index.categories.length,
            cells: index.cellIds.length,
            bytes: bytes.length,
          },
          null,
          2,
        ) + "\n",
      ),
    );
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
