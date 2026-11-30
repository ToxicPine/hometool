import { mkdir, writeFile } from "node:fs/promises";
import type { CommandDescriptor } from "@hometool/cli/command";
import { CliError, describeError } from "@hometool/cli/error";
import { dirname } from "node:path";
import { z } from "zod";
import { writeText } from "@hometool/misc/encoding";
import { envHelp, envSchema, exitCodesHelp } from "../lib/env.ts";
import { resolveIndexPath } from "../lib/load_index.ts";
import {
  buildIndex,
  encodeIndex,
  type PlaceRecord,
} from "../lib/index_format.ts";
import { readPlaces } from "../lib/ingest.ts";
import {
  flagOption,
  repeatableOption,
  stringOption,
} from "@hometool/misc/options";
import { countriesOption } from "../lib/options.ts";

const inputsOption = repeatableOption("input").pipe(
  z.array(z.string()).min(1, {
    error: "expected at least one --input (-i) parquet file",
  }),
);

const argsSchema = z
  .object({
    options: z.strictObject({
      input: inputsOption,
      country: countriesOption,
      index: stringOption("index"),
      "include-closed": flagOption("include-closed").default(false),
    }),
    positionals: z.tuple([], {
      error: "build does not take positional arguments",
    }),
  })
  .transform(({ options }) => {
    return {
      inputs: options.input,
      countries: options.country,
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

Get a country-filtered Parquet file first with 'foursquare download'. Only the
columns this index carries are read, so any others never enter the index.

${envHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, env, signal, stderr }) {
    const indexPath = resolveIndexPath(args.index, env);
    const countries = new Set(args.countries);
    const records: PlaceRecord[] = [];
    for (const input of args.inputs) {
      const kept = await readPlaces(input, {
        countries,
        includeClosed: args.includeClosed,
        signal,
      });
      await writeText(stderr, `${input}: kept ${kept.length}\n`);
      // pushed one at a time: spreading a country's worth of places as
      // arguments overflows the call stack
      for (const place of kept) {
        records.push(place);
      }
    }
    if (records.length === 0) {
      throw new CliError(
        `no places matched ${args.countries.join(
          ", ",
        )} — check the --country codes against the input files`,
      );
    }
    const index = buildIndex(records, args.countries, new Date().toISOString());
    const bytes = encodeIndex(index);
    try {
      await mkdir(dirname(indexPath), { recursive: true });
      await writeFile(indexPath, bytes, { signal });
    } catch (error: unknown) {
      // An interrupt is not a write failure: let it surface as one.
      if (signal.aborted) {
        throw error;
      }
      throw new CliError(
        `could not write the index at ${indexPath}: ${describeError(error)}`,
        { cause: error },
      );
    }
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
