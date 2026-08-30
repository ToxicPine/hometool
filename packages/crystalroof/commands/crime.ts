import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import * as client from "@crystalroof-client/generated/client.ts";
import { CrimeHistoricalCrimeRatesByPostcodeV1GetParams } from "@crystalroof-client/generated/schemas/crimeHistoricalCrimeRatesByPostcodeV1GetParams.zod.ts";
import { CrimeMonthlyCrimesByPostcodeV1GetParams } from "@crystalroof-client/generated/schemas/crimeMonthlyCrimesByPostcodeV1GetParams.zod.ts";
import { CrimeMonthlyCrimesByRadiusV1GetParams } from "@crystalroof-client/generated/schemas/crimeMonthlyCrimesByRadiusV1GetParams.zod.ts";
import { CrimeRateByPostcodeV1GetParams } from "@crystalroof-client/generated/schemas/crimeRateByPostcodeV1GetParams.zod.ts";
import {
  callAndEmit,
  environmentHelp,
  envSchema,
  locationArgumentHelp,
} from "../lib/api.ts";
import {
  enumValues,
  integerValue,
  maybe,
  rawOptions,
  singleValue,
  toggle,
} from "../lib/args.ts";
import { locationSchema } from "../lib/location.ts";

const rateAreaTypes = enumValues(
  CrimeRateByPostcodeV1GetParams.shape.area_type,
);
const historyAreaTypes = enumValues(
  CrimeHistoricalCrimeRatesByPostcodeV1GetParams.shape.area_type,
);
const monthlyMonths = enumValues(
  CrimeMonthlyCrimesByPostcodeV1GetParams.shape.month,
);
const nearbyMonths = enumValues(
  CrimeMonthlyCrimesByRadiusV1GetParams.shape.month,
);

function areaTypeSchema(allowed: readonly string[]) {
  return maybe(
    z.enum(allowed),
    `option --area-type must be one of: ${allowed.join(", ")}`,
  );
}

function monthSchema(allowed: readonly string[]) {
  // allowed[0] is "latest"; the rest run newest to oldest. The vendored
  // enum is frozen at codegen time, so months published after its newest
  // entry must still pass: check only the form and the floor here and let
  // the server own the moving upper bound.
  const oldest = allowed.at(-1) ?? "";
  const message =
    `option --month must be "latest" or a month in YYYY-MM format from ${oldest} onwards`;
  return maybe(
    z.string().refine(
      (month) =>
        month === "latest" ||
        (/^\d{4}-(0[1-9]|1[0-2])$/.test(month) && month >= oldest),
      { error: message },
    ),
    message,
  );
}

const crimeRateArgsSchema = z
  .object({
    options: rawOptions(["area-type"]),
    positionals: z.tuple([z.string()], {
      error: "expected exactly one <location> argument",
    }),
  })
  .transform(({ options, positionals }, ctx) => ({
    location: positionals[0],
    areaType: singleValue(options["area-type"], "area-type", ctx),
  }))
  .pipe(z.object({
    location: locationSchema,
    areaType: areaTypeSchema(rateAreaTypes),
  }));

export const crimeRate = {
  description:
    "Crime rates by type, area ratings and comparison with the national picture",
  options: {
    "area-type": {
      aliases: ["a"],
      value: "<area>",
      description: `Area to report on: ${rateAreaTypes.join(", ")} (default: ${
        rateAreaTypes[0]
      })`,
    },
  },
  help: `${locationArgumentHelp}

${environmentHelp}`,
  argsSchema: crimeRateArgsSchema,
  envSchema,
  async run(context) {
    const { location, areaType } = context.args;
    return await callAndEmit(
      context,
      (options) =>
        client.crimeRateByPostcodeV1Get(
          location,
          areaType === undefined
            ? undefined
            : CrimeRateByPostcodeV1GetParams.parse({ area_type: areaType }),
          options,
        ),
    );
  },
} satisfies CommandDescriptor<typeof crimeRateArgsSchema, typeof envSchema>;

const crimeHistoryArgsSchema = z
  .object({
    options: rawOptions(["area-type"]),
    positionals: z.tuple([z.string()], {
      error: "expected exactly one <location> argument",
    }),
  })
  .transform(({ options, positionals }, ctx) => ({
    location: positionals[0],
    areaType: singleValue(options["area-type"], "area-type", ctx),
  }))
  .pipe(z.object({
    location: locationSchema,
    areaType: areaTypeSchema(historyAreaTypes),
  }));

export const crimeHistory = {
  description: "Historical annual crime rates, in total and by crime type",
  options: {
    "area-type": {
      aliases: ["a"],
      value: "<area>",
      description: `Area to report on: ${
        historyAreaTypes.join(", ")
      } (default: ${historyAreaTypes[0]})`,
    },
  },
  help: `${locationArgumentHelp}

${environmentHelp}`,
  argsSchema: crimeHistoryArgsSchema,
  envSchema,
  async run(context) {
    const { location, areaType } = context.args;
    return await callAndEmit(
      context,
      (options) =>
        client.crimeHistoricalCrimeRatesByPostcodeV1Get(
          location,
          areaType === undefined
            ? undefined
            : CrimeHistoricalCrimeRatesByPostcodeV1GetParams.parse({
              area_type: areaType,
            }),
          options,
        ),
    );
  },
} satisfies CommandDescriptor<typeof crimeHistoryArgsSchema, typeof envSchema>;

const crimeMonthlyArgsSchema = z
  .object({
    options: rawOptions(["month"]),
    positionals: z.tuple([z.string()], {
      error: "expected exactly one <location> argument",
    }),
  })
  .transform(({ options, positionals }, ctx) => ({
    location: positionals[0],
    month: singleValue(options.month, "month", ctx),
  }))
  .pipe(z.object({
    location: locationSchema,
    month: monthSchema(monthlyMonths),
  }));

export const crimeMonthly = {
  description:
    "Crimes recorded in one month in the LSOA around a location, by type",
  options: {
    month: {
      aliases: ["m"],
      value: "<YYYY-MM>",
      description: `Month to report, or "latest"; data reaches back to ${
        monthlyMonths.at(-1)
      } (default: latest)`,
    },
  },
  help: `${locationArgumentHelp}

${environmentHelp}`,
  argsSchema: crimeMonthlyArgsSchema,
  envSchema,
  async run(context) {
    const { location, month } = context.args;
    return await callAndEmit(
      context,
      (options) =>
        client.crimeMonthlyCrimesByPostcodeV1Get(
          location,
          month === undefined
            ? undefined
            : CrimeMonthlyCrimesByPostcodeV1GetParams.parse({ month }),
          options,
        ),
    );
  },
} satisfies CommandDescriptor<typeof crimeMonthlyArgsSchema, typeof envSchema>;

const crimeNearbyArgsSchema = z
  .object({
    options: rawOptions(["radius", "month", "counts-only"]),
    positionals: z.tuple([z.string()], {
      error: "expected exactly one <location> argument",
    }),
  })
  .transform(({ options, positionals }, ctx) => ({
    location: positionals[0],
    radius: integerValue(options.radius, "radius", ctx, { min: 0, max: 3500 }),
    month: singleValue(options.month, "month", ctx),
    countsOnly: toggle(options["counts-only"], "counts-only", ctx),
  }))
  .pipe(z.object({
    location: locationSchema,
    radius: maybe(z.number()),
    month: monthSchema(nearbyMonths),
    countsOnly: z.boolean(),
  }));

export const crimeNearby = {
  description:
    "Individual crimes that occurred within a radius of a location in one month",
  options: {
    radius: {
      aliases: ["r"],
      value: "<metres>",
      description:
        "Radius around the location, 0 to 3500 metres (default: 1609, one mile)",
    },
    month: {
      aliases: ["m"],
      value: "<YYYY-MM>",
      description: `Month to report, or "latest"; data reaches back to ${
        nearbyMonths.at(-1)
      } (default: latest)`,
    },
    "counts-only": {
      description: "Return only counts per crime type, not individual crimes",
    },
  },
  help: `${locationArgumentHelp}

${environmentHelp}`,
  argsSchema: crimeNearbyArgsSchema,
  envSchema,
  async run(context) {
    const { location, radius, month, countsOnly } = context.args;
    const params = {
      ...(radius === undefined ? {} : { radius }),
      ...(month === undefined ? {} : { month }),
      ...(countsOnly ? { counts_only: true } : {}),
    };
    return await callAndEmit(
      context,
      (options) =>
        client.crimeMonthlyCrimesByRadiusV1Get(
          location,
          CrimeMonthlyCrimesByRadiusV1GetParams.partial().parse(params),
          options,
        ),
    );
  },
} satisfies CommandDescriptor<typeof crimeNearbyArgsSchema, typeof envSchema>;
