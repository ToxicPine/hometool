import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import * as client from "@crystalroof-api-client/generated/client.ts";
import { CrimeHistoricalCrimeRatesByPostcodeV1GetParams } from "@crystalroof-api-client/generated/schemas/crimeHistoricalCrimeRatesByPostcodeV1GetParams.zod.ts";
import { CrimeMonthlyCrimesByPostcodeV1GetParams } from "@crystalroof-api-client/generated/schemas/crimeMonthlyCrimesByPostcodeV1GetParams.zod.ts";
import {
  CrimeMonthlyCrimesByRadiusV1GetParams,
  crimeMonthlyCrimesByRadiusV1GetParamsRadiusMax,
  crimeMonthlyCrimesByRadiusV1GetParamsRadiusMin,
} from "@crystalroof-api-client/generated/schemas/crimeMonthlyCrimesByRadiusV1GetParams.zod.ts";
import { CrimeRateByPostcodeV1GetParams } from "@crystalroof-api-client/generated/schemas/crimeRateByPostcodeV1GetParams.zod.ts";
import {
  callAndEmit,
  type GeneratedOperation,
  locationArgumentHelp,
  type QueryParams,
} from "../lib/api.ts";
import { environmentHelp, envSchema, exitCodesHelp } from "../lib/env.ts";
import {
  flagOption,
  generatedEnumOption,
  generatedEnumValues,
  givenParams,
  locationPositional,
  rangedIntegerOption,
  stringOption,
} from "../lib/options.ts";

const monthlyMonths = generatedEnumValues(
  CrimeMonthlyCrimesByPostcodeV1GetParams.shape.month,
);
const nearbyMonths = generatedEnumValues(
  CrimeMonthlyCrimesByRadiusV1GetParams.shape.month,
);

function currentMonth(): string {
  return new Date().toISOString().slice(0, 7);
}

function monthOption(allowed: readonly string[]) {
  // allowed[0] is "latest"; the rest run newest to oldest. The vendored enum
  // is frozen at codegen time, so months published after its newest entry must
  // still pass: check the form and the two ends that cannot move — the oldest
  // month the API has, and the month we are in — and let the server own the
  // moving boundary in between.
  const oldest = allowed.at(-1) ?? "";
  return stringOption("month").refine(
    (month) =>
      month === undefined || month === "latest" ||
      (/^\d{4}-(0[1-9]|1[0-2])$/.test(month) && month >= oldest &&
        month <= currentMonth()),
    {
      error:
        `option --month must be "latest" or a month in YYYY-MM format from ${oldest} up to the current month`,
    },
  );
}

function monthOptionDescriptor(allowed: readonly string[]) {
  return {
    aliases: ["m"],
    value: "<YYYY-MM>",
    description: `Month to report, or "latest"; data reaches back to ${
      allowed.at(-1)
    } (default: latest)`,
  };
}

interface AreaRatesSpec<Params extends QueryParams> {
  readonly description: string;
  readonly operation: GeneratedOperation<Params>;
  /** Statistical areas the method publishes, finest first. */
  readonly areaTypes: readonly string[];
}

/**
 * Crime rates for the statistical area around a location: the current picture
 * and the historical one are the same command with a different method behind
 * them.
 */
function areaRatesCommand<Params extends QueryParams>(
  spec: AreaRatesSpec<Params>,
) {
  const argsSchema = z
    .object({
      options: z.strictObject({
        "area-type": generatedEnumOption("area-type", spec.areaTypes),
      }),
      positionals: locationPositional,
    })
    .transform(({ options, positionals }) => ({
      location: positionals[0],
      areaType: options["area-type"],
    }));

  return {
    description: spec.description,
    options: {
      "area-type": {
        aliases: ["a"],
        value: "<area>",
        description: `Area to report on: ${
          spec.areaTypes.join(", ")
        } (default: ${spec.areaTypes[0]})`,
      },
    },
    help: `${locationArgumentHelp}

${environmentHelp}

${exitCodesHelp}`,
    argsSchema,
    envSchema,
    async run(context) {
      const { location, areaType } = context.args;
      return await callAndEmit(
        context,
        (options) =>
          spec.operation(
            location,
            givenParams({ area_type: areaType }),
            options,
          ),
      );
    },
  } satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
}

export const crimeRate = areaRatesCommand({
  description:
    "Crime rates by type, area ratings and comparison with the national picture",
  operation: client.crimeRateByPostcodeV1Get,
  areaTypes: generatedEnumValues(
    CrimeRateByPostcodeV1GetParams.shape.area_type,
  ),
});

export const crimeHistory = areaRatesCommand({
  description: "Historical annual crime rates, in total and by crime type",
  operation: client.crimeHistoricalCrimeRatesByPostcodeV1Get,
  areaTypes: generatedEnumValues(
    CrimeHistoricalCrimeRatesByPostcodeV1GetParams.shape.area_type,
  ),
});

const crimeMonthlyArgsSchema = z
  .object({
    options: z.strictObject({ month: monthOption(monthlyMonths) }),
    positionals: locationPositional,
  })
  .transform(({ options, positionals }) => ({
    location: positionals[0],
    month: options.month,
  }));

export const crimeMonthly = {
  description:
    "Crimes recorded in one month in the LSOA around a location, by type",
  options: { month: monthOptionDescriptor(monthlyMonths) },
  help: `${locationArgumentHelp}

${environmentHelp}

${exitCodesHelp}`,
  argsSchema: crimeMonthlyArgsSchema,
  envSchema,
  async run(context) {
    const { location, month } = context.args;
    return await callAndEmit(
      context,
      (options) =>
        client.crimeMonthlyCrimesByPostcodeV1Get(
          location,
          givenParams({ month }),
          options,
        ),
    );
  },
} satisfies CommandDescriptor<typeof crimeMonthlyArgsSchema, typeof envSchema>;

const crimeNearbyArgsSchema = z
  .object({
    options: z.strictObject({
      radius: rangedIntegerOption("radius", {
        min: crimeMonthlyCrimesByRadiusV1GetParamsRadiusMin,
        max: crimeMonthlyCrimesByRadiusV1GetParamsRadiusMax,
      }),
      month: monthOption(nearbyMonths),
      "counts-only": flagOption("counts-only"),
    }),
    positionals: locationPositional,
  })
  .transform(({ options, positionals }) => ({
    location: positionals[0],
    radius: options.radius,
    month: options.month,
    countsOnly: options["counts-only"] ?? false,
  }));

export const crimeNearby = {
  description:
    "Individual crimes that occurred within a radius of a location in one month",
  options: {
    radius: {
      aliases: ["r"],
      value: "<metres>",
      description:
        `Radius around the location, ${crimeMonthlyCrimesByRadiusV1GetParamsRadiusMin} to ${crimeMonthlyCrimesByRadiusV1GetParamsRadiusMax} metres (default: 1609, one mile)`,
    },
    month: monthOptionDescriptor(nearbyMonths),
    "counts-only": {
      value: "[true|false]",
      description: "Return only counts per crime type, not individual crimes",
    },
  },
  help: `${locationArgumentHelp}

${environmentHelp}

${exitCodesHelp}`,
  argsSchema: crimeNearbyArgsSchema,
  envSchema,
  async run(context) {
    const { location, radius, month, countsOnly } = context.args;
    return await callAndEmit(
      context,
      (options) =>
        client.crimeMonthlyCrimesByRadiusV1Get(
          location,
          givenParams({ radius, month, counts_only: countsOnly }),
          options,
        ),
    );
  },
} satisfies CommandDescriptor<typeof crimeNearbyArgsSchema, typeof envSchema>;
