import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import * as client from "@hometool/crystalroof-api-client/generated/client.ts";
import { callAndEmit, locationArgumentHelp } from "../lib/api.ts";
import { environmentHelp, envSchema, exitCodesHelp } from "../lib/env.ts";
import { locationCommand } from "../lib/command.ts";
import { enumOption, locationPositional } from "../lib/options.ts";
import { postcodeOrCoordinatesSchema } from "../lib/location.ts";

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

const postcodeDetailsArgsSchema = z
  .object({
    options: z.strictObject({}),
    positionals: z.tuple([postcodeOrCoordinatesSchema], {
      error: "expected exactly one <location> argument",
    }),
  })
  .transform(({ positionals }) => ({ location: positionals[0] }));

export const postcodeDetails = {
  description:
    "Detailed geographic information about a postcode or coordinates",
  options: {},
  help: `Arguments:
  <location>  UK postcode ("W6 0WW" or w60ww) or coordinates as <lat>,<long>
              (51.496105,-0.242921); this method does not accept UPRNs

${environmentHelp}

${exitCodesHelp}`,
  argsSchema: postcodeDetailsArgsSchema,
  envSchema,
  async run(context) {
    return await callAndEmit(context, (options) =>
      client.geographyPostcodeDetailsV1Get(context.args.location, options),
    );
  },
} satisfies CommandDescriptor<
  typeof postcodeDetailsArgsSchema,
  typeof envSchema
>;

const councilTaxArgsSchema = z
  .object({
    options: z.strictObject({}),
    positionals: z.tuple(
      [
        z
          .string()
          .min(5, {
            error:
              'expected a full property address, e.g. "Flat 1, Invermead Close, London, W6 0WW"',
          })
          // The address is the last segment of the request path, so a "?", "#" or
          // "/" in it would silently turn the rest into query parameters or
          // another path segment: a different question, quietly answered.
          .refine((address) => !/[?#/]/.test(address), {
            error:
              "an address cannot contain ?, # or /; drop them and try again",
          }),
      ],
      { error: "expected exactly one <address> argument (quote it)" },
    ),
  })
  .transform(({ positionals }) => ({ address: positionals[0] }));

export const councilTax = {
  description: "Council tax band and current charges for a property address",
  options: {},
  help: `Arguments:
  <address>  Full property address as a single quoted argument, e.g.
             "Flat 1 at GND FLR Charlotte Court, Invermead Close, London, W6 0WW"

${environmentHelp}

${exitCodesHelp}`,
  argsSchema: councilTaxArgsSchema,
  envSchema,
  async run(context) {
    return await callAndEmit(context, (options) =>
      client.councilTaxByAddressV1Get(context.args.address, options),
    );
  },
} satisfies CommandDescriptor<typeof councilTaxArgsSchema, typeof envSchema>;

const floodRiskArgsSchema = z
  .object({
    options: z.strictObject({
      "api-version": enumOption("api-version", ["1", "2"]),
    }),
    positionals: locationPositional,
  })
  .transform(({ options, positionals }) => ({
    location: positionals[0],
    apiVersion: options["api-version"] ?? "2",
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
  help: `${locationArgumentHelp}

${environmentHelp}

${exitCodesHelp}`,
  argsSchema: floodRiskArgsSchema,
  envSchema,
  async run(context) {
    const { location, apiVersion } = context.args;
    return await callAndEmit(context, (options) =>
      apiVersion === "1"
        ? client.environmentFloodRiskV1Get(location, options)
        : client.environmentFloodRiskV2Get(location, options),
    );
  },
} satisfies CommandDescriptor<typeof floodRiskArgsSchema, typeof envSchema>;
