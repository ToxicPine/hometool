import type { CommandDescriptor } from "@hometool/cli/command";
import { z } from "zod";
import { encoder } from "@hometool/misc/encoding";
import {
  envHelp,
  envSchema,
  exitCodesHelp,
  NO_INDEX_LOCATION,
} from "../lib/env.ts";
import { decodeIndex } from "../lib/index_format.ts";
import { categoryTree } from "../lib/category.ts";
import { stringOption } from "@hometool/misc/options";

const argsSchema = z
  .object({
    options: z.strictObject({ index: stringOption("index") }),
    positionals: z.tuple([], {
      error: "categories does not take positional arguments",
    }),
  })
  .transform(({ options }) => ({ index: options.index }));

export const categories = {
  description: "List what an index holds: countries, categories, place count",
  options: {
    index: {
      value: "<file>",
      description: "Read the index from here instead of the default location",
    },
  },
  help: `Prints the index's provenance and its category vocabulary as the
hierarchy it describes. Every path through that tree is a valid
--category argument for 'places within', so redirect it to keep the
vocabulary as a file:

  foursquare categories > categories.json

Foursquare publishes no machine-readable taxonomy, so this is derived
from the labels the indexed places actually carry — a different release,
or a different set of countries, can hold a different vocabulary.

${envHelp}

${exitCodesHelp}`,
  argsSchema,
  envSchema,
  async run({ args, env, stdout, stderr }) {
    const indexPath = args.index ?? env.defaultIndexPath;
    if (indexPath === undefined) {
      await stderr.write(encoder.encode(`error: ${NO_INDEX_LOCATION}\n`));
      return 1;
    }
    let bytes: Uint8Array;
    try {
      bytes = await Deno.readFile(indexPath);
    } catch {
      await stderr.write(
        encoder.encode(
          `error: no index at ${indexPath} — run 'foursquare build' first\n`,
        ),
      );
      return 1;
    }
    const index = decodeIndex(bytes);
    await stdout.write(
      encoder.encode(
        JSON.stringify(
          {
            index: indexPath,
            builtAt: index.builtAt,
            countries: index.countries,
            places: index.count,
            labels: index.categories.length,
            categories: categoryTree(index.categories),
          },
          null,
          2,
        ) + "\n",
      ),
    );
    return 0;
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
