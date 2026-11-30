import type { CommandOptionDescriptor } from "@hometool/cli/command";
import { z } from "zod";
import {
  commaListEnumOption,
  commaListOption,
  enumOption,
  flagOption,
  integerOption,
  numberChoiceOption,
} from "@hometool/misc/options";
import type { ChannelFilters, SearchFilters } from "./property_search_api.ts";

// The filter vocabulary is shared by every command that runs a search, so the
// flags, their wire mapping and the help text cannot drift apart.

export const DEFAULT_CHANNEL = "buy";

export const sortTypes = {
  "price-asc": 1,
  "price-desc": 2,
  newest: 6,
  oldest: 10,
} as const;

export const radii = [0, 0.25, 0.5, 1, 3, 5, 10, 15, 20, 30, 40] as const;

export const daysSinceAdded = [1, 3, 7, 14] as const;

export const propertyTypes = [
  "flat",
  "detached",
  "semi-detached",
  "terraced",
  "bungalow",
  "land",
  "park-home",
  "private-halls",
] as const;

// Rightmove accepts a wrong-channel feature and then quietly matches nothing —
// asking to buy a house share, or to rent at auction, returns zero results with
// no error. These vocabularies were read off live searches; the discriminated
// union below is what stops those combinations being expressible at all.
export const buyMustHave = [
  "garden",
  "parking",
  "newHome",
  "retirement",
  "sharedOwnership",
  "auction",
] as const;

export const rentMustHave = [
  "garden",
  "parking",
  "newHome",
  "retirement",
  "houseShare",
  "student",
] as const;

export const buyDontShow = [
  "newHome",
  "retirement",
  "sharedOwnership",
  "auction",
] as const;

export const rentDontShow = [
  "newHome",
  "retirement",
  "houseShare",
  "student",
] as const;

function vocabulary(
  ...sets: readonly (readonly string[])[]
): [string, ...string[]] {
  const [first, ...rest] = [...new Set(sets.flat())];
  if (first === undefined) {
    throw new Error("a filter vocabulary needs at least one value");
  }
  return [first, ...rest];
}

// Parsed loosely here, then narrowed to the channel's vocabulary by
// channelOptionsSchema, so the error names the channel rather than the union.
export const filterOptionSchemas = {
  channel: enumOption("channel", ["buy", "rent"]),
  "min-price": integerOption("min-price"),
  "max-price": integerOption("max-price"),
  "min-bedrooms": integerOption("min-bedrooms"),
  "max-bedrooms": integerOption("max-bedrooms"),
  type: commaListEnumOption("type", propertyTypes),
  "days-since-added": numberChoiceOption("days-since-added", daysSinceAdded),
  "include-sstc": flagOption("include-sstc"),
  "include-let-agreed": flagOption("include-let-agreed"),
  "must-have": commaListEnumOption(
    "must-have",
    vocabulary(buyMustHave, rentMustHave),
  ),
  "dont-show": commaListEnumOption(
    "dont-show",
    vocabulary(buyDontShow, rentDontShow),
  ),
  keywords: commaListOption("keywords"),
};

export type FilterOptions = {
  [Name in keyof typeof filterOptionSchemas]: z.output<
    (typeof filterOptionSchemas)[Name]
  >;
};

// The other channel's switch must be absent, not merely false: `--channel
// rent --include-sstc=false` asks for something that does not exist, and
// answering it with a silent yes is how the tri-state gets wasted.
function onlyOn(flag: string, channel: string) {
  return z
    .undefined({
      error: `option --${flag} only applies to --channel ${channel}`,
    })
    .optional();
}

function featuresFor<const Values extends readonly [string, ...string[]]>(
  flag: string,
  channel: string,
  values: Values,
) {
  return z.array(
    z.enum(values, {
      error: `option --${flag} for --channel ${channel} must be one of: ${values.join(
        ", ",
      )}`,
    }),
  );
}

// Everything that differs between the two channels lives here, so a buy search
// cannot carry rent-only features and vice versa — in the parsed value as much
// as at the command line.
export const channelOptionsSchema = z.discriminatedUnion("channel", [
  z.object({
    channel: z.literal("buy"),
    mustHave: featuresFor("must-have", "buy", buyMustHave),
    dontShow: featuresFor("dont-show", "buy", buyDontShow),
    includeSSTC: z.boolean().optional(),
    includeLetAgreed: onlyOn("include-let-agreed", "rent"),
  }),
  z.object({
    channel: z.literal("rent"),
    mustHave: featuresFor("must-have", "rent", rentMustHave),
    dontShow: featuresFor("dont-show", "rent", rentDontShow),
    includeSSTC: onlyOn("include-sstc", "buy"),
    includeLetAgreed: z.boolean().optional(),
  }),
]);

export type ChannelOptions = z.output<typeof channelOptionsSchema>;

// The union keys its issues by field name; the person reading them typed
// flags, so the path says which flag.
const flagsByField: Record<string, string> = {
  channel: "channel",
  mustHave: "must-have",
  dontShow: "dont-show",
  includeSSTC: "include-sstc",
  includeLetAgreed: "include-let-agreed",
};

/**
 * Parses the channel-dependent options, raising any issues under the
 * command's options path; undefined means issues were raised and the
 * caller should return z.NEVER.
 */
export function parseChannelOptions(
  options: FilterOptions,
  ctx: z.core.$RefinementCtx,
): ChannelOptions | undefined {
  const parsed = channelOptionsSchema.safeParse({
    channel: options.channel ?? DEFAULT_CHANNEL,
    mustHave: options["must-have"],
    dontShow: options["dont-show"],
    includeSSTC: options["include-sstc"],
    includeLetAgreed: options["include-let-agreed"],
  });
  if (parsed.success) {
    return parsed.data;
  }
  for (const issue of parsed.error.issues) {
    const path = issue.path.map(
      (step) => flagsByField[String(step)] ?? String(step),
    );
    ctx.addIssue({
      code: "custom",
      path: ["options", ...path],
      message: issue.message,
    });
  }
  return undefined;
}

// An absent switch is the same search as an explicit --include-sstc=false, so
// this is where "not given" finally becomes "no".
function toChannelFilters(channelOptions: ChannelOptions): ChannelFilters {
  return channelOptions.channel === "buy"
    ? { channel: "BUY", includeSSTC: channelOptions.includeSSTC ?? false }
    : {
        channel: "RENT",
        includeLetAgreed: channelOptions.includeLetAgreed ?? false,
      };
}

export function toSearchFilters(
  options: FilterOptions,
  channelOptions: ChannelOptions,
): SearchFilters {
  return {
    ...toChannelFilters(channelOptions),
    minPrice: options["min-price"],
    maxPrice: options["max-price"],
    minBedrooms: options["min-bedrooms"],
    maxBedrooms: options["max-bedrooms"],
    propertyTypes: options.type,
    maxDaysSinceAdded: options["days-since-added"],
    keywords: options.keywords,
    mustHave: channelOptions.mustHave,
    dontShow: channelOptions.dontShow,
  };
}

export const filterOptionDescriptors: Readonly<
  Record<keyof typeof filterOptionSchemas, CommandOptionDescriptor>
> = {
  channel: {
    aliases: ["c"],
    value: "<buy|rent>",
    description: `Listing channel (default: ${DEFAULT_CHANNEL})`,
  },
  "min-price": { value: "<gbp>", description: "Minimum price (pcm for rent)" },
  "max-price": { value: "<gbp>", description: "Maximum price (pcm for rent)" },
  "min-bedrooms": { value: "<n>", description: "Minimum bedrooms" },
  "max-bedrooms": { value: "<n>", description: "Maximum bedrooms" },
  type: {
    value: "<type>",
    description: `Property type (repeatable): ${propertyTypes.join(", ")}`,
  },
  "days-since-added": {
    value: "<days>",
    description: `Only listings added in the last N days: ${daysSinceAdded.join(
      ", ",
    )}`,
  },
  "include-sstc": {
    value: "[true|false]",
    description: "buy only: include listings sold subject to contract",
  },
  "include-let-agreed": {
    value: "[true|false]",
    description: "rent only: include listings already let agreed",
  },
  "must-have": {
    value: "<feature>",
    description: `Required feature (repeatable). buy: ${buyMustHave.join(
      ", ",
    )}; rent: ${rentMustHave.join(", ")}`,
  },
  "dont-show": {
    value: "<feature>",
    description: `Excluded feature (repeatable). buy: ${buyDontShow.join(
      ", ",
    )}; rent: ${rentDontShow.join(", ")}`,
  },
  keywords: {
    value: "<word>",
    description: "Keyword the listing must mention (repeatable)",
  },
};
