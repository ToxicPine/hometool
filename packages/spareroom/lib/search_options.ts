import type { CommandOptionDescriptor } from "@hometool/cli/command";
import { z } from "zod";
import {
  commaListEnumOption,
  enumOption,
  flagOption,
  integerOption,
  numberChoiceOption,
  stringOption,
} from "@hometool/misc/options";
import { adTypes } from "./schemas.ts";

// The filter vocabulary is shared by every command that runs or saves a
// search, so the flags, their wire mapping and the help text cannot drift
// apart. Names and values were read off SpareRoom's advanced search form.
//
// Filters describe rooms, so they chiefly narrow --type offered searches.
// SpareRoom silently ignores a filter the selected ad type does not use —
// the search still returns results, it is just wider than the flag asked
// for — which is why the help below says which type each flag belongs to.

export const DEFAULT_AD_TYPE = "offered";

// The radii SpareRoom's own search form offers, in miles.
export const milesFromMaxChoices = [
  0,
  1,
  2,
  3,
  4,
  5,
  10,
  15,
  20,
  30,
  40,
] as const;

export const termMonths = [
  0,
  1,
  2,
  3,
  4,
  5,
  6,
  7,
  8,
  9,
  10,
  11,
  12,
  15,
  18,
  21,
  24,
  36,
] as const;

export const roomTypes = ["double", "single"] as const;
export const roomsForValues = ["females", "males", "couples"] as const;
export const shareTypes = ["professional", "student"] as const;
export const genderFilters = ["females", "males", "mixed"] as const;
export const daysOfWeekValues = ["7-days", "mon-fri", "weekends"] as const;
export const postedByValues = [
  "private_landlords",
  "flatmates",
  "live_in",
  "live_out",
] as const;

export const accommodationValues = [
  "existing-shares",
  "studios",
  "whole-properties",
] as const;

const accommodationWire: Record<
  (typeof accommodationValues)[number],
  string
> = {
  "existing-shares": "showme_rooms",
  studios: "showme_1beds",
  "whole-properties": "showme_buddyup_properties",
};

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, {
  error: "option --available-from must be a yyyy-mm-dd date",
});

export const filterOptionSchemas = {
  type: enumOption("type", adTypes),
  accommodation: commaListEnumOption("accommodation", accommodationValues),
  "min-rent": integerOption("min-rent"),
  "max-rent": integerOption("max-rent"),
  per: enumOption("per", ["pw", "pcm"]),
  "room-type": enumOption("room-type", roomTypes),
  ensuite: flagOption("ensuite"),
  furnished: flagOption("furnished"),
  "bills-included": flagOption("bills-included"),
  "rooms-for": enumOption("rooms-for", roomsForValues),
  "min-beds": integerOption("min-beds", { min: 1 }),
  "max-beds": integerOption("max-beds", { min: 1 }),
  smoking: flagOption("smoking"),
  "min-term": numberChoiceOption("min-term", termMonths),
  "max-term": numberChoiceOption("max-term", termMonths),
  "available-from": stringOption("available-from").pipe(isoDate.optional()),
  "share-type": enumOption("share-type", shareTypes),
  "gender-filter": enumOption("gender-filter", genderFilters),
  "min-age": integerOption("min-age", { min: 18 }),
  "max-age": integerOption("max-age", { min: 18 }),
  keyword: stringOption("keyword"),
  pets: flagOption("pets"),
  parking: flagOption("parking"),
  "disabled-access": flagOption("disabled-access"),
  vegetarian: flagOption("vegetarian"),
  "no-deposit": flagOption("no-deposit"),
  "short-lets": flagOption("short-lets"),
  "photos-only": flagOption("photos-only"),
  "free-to-contact": flagOption("free-to-contact"),
  "verified-only": flagOption("verified-only"),
  "days-of-week": enumOption("days-of-week", daysOfWeekValues),
  "posted-by": enumOption("posted-by", postedByValues),
};

// Optional properties, because a piped `.optional()` (like available-from's
// date check) infers one, and readers cannot tell absent from undefined.
export type FilterOptions = {
  [Name in keyof typeof filterOptionSchemas]?: z.output<
    (typeof filterOptionSchemas)[Name]
  >;
};

export interface SearchFilters {
  adType: (typeof adTypes)[number];
  params: Record<string, string>;
}

// "Y" when asked for, absent otherwise: SpareRoom's checkboxes have no off
// state on the wire, so --pets=false is the same search as no flag at all.
function setYes(
  params: Record<string, string>,
  name: string,
  value: boolean | undefined,
): void {
  if (value) {
    params[name] = "Y";
  }
}

function setYesNo(
  params: Record<string, string>,
  name: string,
  value: boolean | undefined,
): void {
  if (value !== undefined) {
    params[name] = value ? "Y" : "N";
  }
}

const daysOfWeekWire: Record<(typeof daysOfWeekValues)[number], string> = {
  "7-days": "7 days a week",
  "mon-fri": "Mon to Fri only",
  weekends: "Weekends only",
};

const shareTypeWire: Record<(typeof shareTypes)[number], string> = {
  professional: "P",
  student: "S",
};

/** The wire parameters a set of filter options asks for. */
export function toSearchFilters(options: FilterOptions): SearchFilters {
  const adType = options.type ?? DEFAULT_AD_TYPE;
  const params: Record<string, string> = {};
  if (adType === "offered") {
    const requested = options.accommodation?.length
      ? new Set(options.accommodation)
      : new Set(accommodationValues);
    for (const value of accommodationValues) {
      if (requested.has(value)) {
        params[accommodationWire[value]] = "Y";
      }
    }
  }
  const scalars: Record<string, string | number | undefined> = {
    min_rent: options["min-rent"],
    max_rent: options["max-rent"],
    room_types: options["room-type"],
    rooms_for: options["rooms-for"],
    min_beds: options["min-beds"],
    max_beds: options["max-beds"],
    min_term: options["min-term"],
    max_term: options["max-term"],
    genderfilter: options["gender-filter"],
    min_age_req: options["min-age"],
    max_age_req: options["max-age"],
    keyword: options.keyword,
    posted_by: options["posted-by"],
  };
  for (const [name, value] of Object.entries(scalars)) {
    if (value !== undefined) {
      params[name] = String(value);
    }
  }
  // rent bounds are meaningless without a period, and pcm is what the site
  // assumes when its own forms post one
  if (options["min-rent"] !== undefined || options["max-rent"] !== undefined) {
    params.per = options.per ?? "pcm";
  }
  if (options["share-type"] !== undefined) {
    params.share_type = shareTypeWire[options["share-type"]];
  }
  if (options["days-of-week"] !== undefined) {
    params.days_of_wk_available = daysOfWeekWire[options["days-of-week"]];
  }
  const availableFrom = options["available-from"];
  if (availableFrom !== undefined) {
    const [year, month, day] = availableFrom.split("-");
    params.available_search = "Y";
    params.year_avail = year;
    params.mon_avail = month;
    params.day_avail = day;
  }
  if (options["bills-included"]) {
    params.bills_inc = "Yes";
  }
  setYesNo(params, "furnished", options.furnished);
  setYesNo(params, "smoking", options.smoking);
  setYes(params, "ensuite", options.ensuite);
  setYes(params, "pets_req", options.pets);
  setYes(params, "parking", options.parking);
  setYes(params, "disabled_access", options["disabled-access"]);
  setYes(params, "vegetarians", options.vegetarian);
  setYes(params, "no_deposit", options["no-deposit"]);
  setYes(params, "short_lets_considered", options["short-lets"]);
  setYes(params, "photoadsonly", options["photos-only"]);
  setYes(params, "free_to_contact", options["free-to-contact"]);
  setYes(params, "verified_users", options["verified-only"]);
  return { adType, params };
}

export const filterOptionDescriptors: Readonly<
  Record<keyof typeof filterOptionSchemas, CommandOptionDescriptor>
> = {
  type: {
    aliases: ["t"],
    value: "<kind>",
    description:
      `Ad type: offered (rooms), wanted (people seeking rooms), buddyup (default: ${DEFAULT_AD_TYPE})`,
  },
  accommodation: {
    value: `<${accommodationValues.join("|")}>`,
    description:
      "offered: listing kind; repeat or comma-separate (default: all)",
  },
  "min-rent": { value: "<gbp>", description: "Minimum rent" },
  "max-rent": { value: "<gbp>", description: "Maximum rent" },
  per: {
    value: "<pw|pcm>",
    description: "Period the rent bounds are in (default: pcm)",
  },
  "room-type": {
    value: "<kind>",
    description: `offered: room size, one of: ${roomTypes.join(", ")}`,
  },
  ensuite: { value: "[true|false]", description: "offered: ensuite rooms" },
  furnished: {
    value: "[true|false]",
    description: "offered: furnished (true) or unfurnished (false)",
  },
  "bills-included": {
    value: "[true|false]",
    description: "offered: rent includes bills",
  },
  "rooms-for": {
    value: "<who>",
    description: `offered: rooms suitable for: ${roomsForValues.join(", ")}`,
  },
  "min-beds": {
    value: "<n>",
    description: "offered: minimum bedrooms in the property",
  },
  "max-beds": {
    value: "<n>",
    description: "offered: maximum bedrooms in the property",
  },
  smoking: {
    value: "[true|false]",
    description: "Smoking households (true) or non-smoking only (false)",
  },
  "min-term": {
    value: "<months>",
    description: `Minimum stay in months: ${termMonths.join(", ")}`,
  },
  "max-term": {
    value: "<months>",
    description: `Maximum stay in months: ${termMonths.join(", ")}`,
  },
  "available-from": {
    value: "<date>",
    description: "Available on or before this yyyy-mm-dd date",
  },
  "share-type": {
    value: "<kind>",
    description: `Household type: ${shareTypes.join(", ")}`,
  },
  "gender-filter": {
    value: "<mix>",
    description: `Household gender mix: ${genderFilters.join(", ")}`,
  },
  "min-age": { value: "<age>", description: "Minimum household age" },
  "max-age": { value: "<age>", description: "Maximum household age" },
  keyword: { value: "<text>", description: "Ad text must mention this" },
  pets: { value: "[true|false]", description: "offered: pets considered" },
  parking: { value: "[true|false]", description: "offered: parking available" },
  "disabled-access": {
    value: "[true|false]",
    description: "offered: disabled access",
  },
  vegetarian: {
    value: "[true|false]",
    description: "Vegetarian/vegan household preferred",
  },
  "no-deposit": { value: "[true|false]", description: "offered: no deposit" },
  "short-lets": {
    value: "[true|false]",
    description: "offered: short lets considered",
  },
  "photos-only": {
    value: "[true|false]",
    description: "Only ads with photos",
  },
  "free-to-contact": {
    value: "[true|false]",
    description: "Only ads free to contact for early birds",
  },
  "verified-only": {
    value: "[true|false]",
    description: "Only verified advertisers",
  },
  "days-of-week": {
    value: "<avail>",
    description: `offered: availability, one of: ${
      daysOfWeekValues.join(", ")
    }`,
  },
  "posted-by": {
    value: "<who>",
    description: `offered: advertiser kind: ${postedByValues.join(", ")}`,
  },
};
