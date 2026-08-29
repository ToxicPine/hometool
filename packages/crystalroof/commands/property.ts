import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import * as client from "@crystalroof-client/generated/client.ts";
import {
  callAndEmit,
  environmentHelp,
  envSchema,
  locationArgumentHelp,
} from "../lib/api.ts";
import { rawOptions, singleValue } from "../lib/args.ts";
import {
  locationSchema,
  postcodeOrCoordinatesSchema,
} from "../lib/location.ts";

const locationArgsSchema = z.object({
  options: rawOptions([]),
  positionals: z.tuple([locationSchema], {
    error: "expected exactly one <location> argument",
  }),
}).transform(({ positionals }) => ({ location: positionals[0] }));

/** Single-location lookups that take no options. */
function locationCommand(
  description: string,
  invoke: (
    location: string,
    options: Parameters<typeof client.deprivationIndicesByPostcodeV1Get>[1],
  ) => ReturnType<typeof client.deprivationIndicesByPostcodeV1Get>,
  notes = "",
): CommandDescriptor<typeof locationArgsSchema, typeof envSchema> {
  return {
    description,
    options: {},
    optionAliases: {},
    help: `${locationArgumentHelp}
${notes === "" ? "" : `\n${notes}\n`}
${environmentHelp}`,
    argsSchema: locationArgsSchema,
    envSchema,
    async run(context) {
      await callAndEmit(
        context,
        (options) => invoke(context.args.location, options),
      );
    },
  };
}

export const deprivation = locationCommand(
  "Relative deprivation indices (IMD) for the area around a location",
  client.deprivationIndicesByPostcodeV1Get,
);

export const income = locationCommand(
  "Mean annual household income estimate (2020) for small areas",
  client.incomeMeanHouseholdIncomeByPostcodeV1Get,
);

export const broadband = locationCommand(
  "Broadband availability, including superfast and gigabit coverage",
  client.internetBroadbandAvailabilityV1Get,
);

export const areaClassification = locationCommand(
  "London Output Area Classification (LOAC) supergroup and group",
  client.areaClassificationLondonOutputAreaByPostcodeV1Get,
  "Only locations within Greater London are classified.",
);

const postcodeDetailsArgsSchema = z.object({
  options: rawOptions([]),
  positionals: z.tuple([postcodeOrCoordinatesSchema], {
    error: "expected exactly one <location> argument",
  }),
}).transform(({ positionals }) => ({ location: positionals[0] }));

export const postcodeDetails = {
  description:
    "Detailed geographic information about a postcode or coordinates",
  options: {},
  optionAliases: {},
  help: `Arguments:
  <location>  UK postcode ("W6 0WW" or w60ww) or coordinates as <lat>,<long>
              (51.496105,-0.242921); this method does not accept UPRNs

${environmentHelp}`,
  argsSchema: postcodeDetailsArgsSchema,
  envSchema,
  async run(context) {
    await callAndEmit(
      context,
      (options) =>
        client.geographyPostcodeDetailsV1Get(context.args.location, options),
    );
  },
} satisfies CommandDescriptor<
  typeof postcodeDetailsArgsSchema,
  typeof envSchema
>;

const councilTaxArgsSchema = z.object({
  options: rawOptions([]),
  positionals: z.tuple([
    z.string().min(5, {
      error:
        'expected a full property address, e.g. "Flat 1, Invermead Close, London, W6 0WW"',
    }),
  ], { error: "expected exactly one <address> argument (quote it)" }),
}).transform(({ positionals }) => ({ address: positionals[0] }));

export const councilTax = {
  description: "Council tax band and current charges for a property address",
  options: {},
  optionAliases: {},
  help: `Arguments:
  <address>  Full property address as a single quoted argument, e.g.
             "Flat 1 at GND FLR Charlotte Court, Invermead Close, London, W6 0WW"

${environmentHelp}`,
  argsSchema: councilTaxArgsSchema,
  envSchema,
  async run(context) {
    await callAndEmit(
      context,
      (options) =>
        client.councilTaxByAddressV1Get(context.args.address, options),
    );
  },
} satisfies CommandDescriptor<typeof councilTaxArgsSchema, typeof envSchema>;

const floodRiskArgsSchema = z
  .object({
    options: rawOptions(["api-version"]),
    positionals: z.tuple([z.string()], {
      error: "expected exactly one <location> argument",
    }),
  })
  .transform(({ options, positionals }, ctx) => ({
    location: positionals[0],
    apiVersion: singleValue(options["api-version"], "api-version", ctx) ?? "2",
  }))
  .pipe(z.object({
    location: locationSchema,
    apiVersion: z.enum(["1", "2"], {
      error: "option --api-version must be 1 or 2",
    }),
  }));

export const floodRisk = {
  description: "Flood risk for a location (v2 breaks risk down by source)",
  options: {
    "api-version": {
      value: "<1|2>",
      description:
        "API method version: 2 reports rivers, sea and surface water separately, 1 reports a single rating (default: 2)",
    },
  },
  optionAliases: {},
  help: `${locationArgumentHelp}

${environmentHelp}`,
  argsSchema: floodRiskArgsSchema,
  envSchema,
  async run(context) {
    const { location, apiVersion } = context.args;
    await callAndEmit(
      context,
      (options) =>
        apiVersion === "1"
          ? client.environmentFloodRiskV1Get(location, options)
          : client.environmentFloodRiskV2Get(location, options),
    );
  },
} satisfies CommandDescriptor<typeof floodRiskArgsSchema, typeof envSchema>;
