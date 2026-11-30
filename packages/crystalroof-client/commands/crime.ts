import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import { writeJson } from "@hometool/misc/encoding";
import { rangedIntegerOption, valueOption } from "@hometool/misc/options";
import { fetchCrime, fetchNearbyCrime } from "../lib/api.ts";
import {
  type CrimeMonth,
  crimeMonthSchema,
  crimeWindowMonthsSchema,
} from "../lib/crime_month.ts";
import {
  clientFromEnv,
  envHelp,
  envSchema,
  exitCodesHelp,
} from "../lib/env.ts";
import { postcodeArgumentHelp, postcodeSchema } from "../lib/postcode.ts";

const monthOptionSchema = valueOption("month", crimeMonthSchema).transform(
  (month): CrimeMonth => month ?? "latest",
);

const crimeArgsSchema = z
  .object({
    options: z.strictObject({
      month: monthOptionSchema,
    }),
    positionals: z.tuple([postcodeSchema], {
      error: "expected exactly one <postcode> argument",
    }),
  })
  .transform(({ options, positionals }) => ({
    postcode: positionals[0],
    month: options.month,
  }));

const monthOption = {
  value: "<latest|YYYY-MM>",
  description:
    'Crime data month; "latest" discovers the current month from the report page (default: latest)',
} as const;

export const crime = {
  description: "Fetch crime rates and annual trends for a postcode",
  usage: "[--month <latest|YYYY-MM>] <postcode>",
  options: { month: monthOption },
  help: `${postcodeArgumentHelp}

The website endpoint returns ordered rate/bucket arrays and annual trend data.

${envHelp}

${exitCodesHelp}`,
  argsSchema: crimeArgsSchema,
  envSchema,
  async run({ args, env, signal, stdout }) {
    const data = await fetchCrime(
      clientFromEnv(env, signal),
      args.postcode,
      args.month,
    );
    await writeJson(stdout, data);
    return 0;
  },
} satisfies CommandDescriptor<typeof crimeArgsSchema, typeof envSchema>;

const nearbyArgsSchema = z
  .object({
    options: z.strictObject({
      month: monthOptionSchema,
      months: rangedIntegerOption("months", { min: 1, max: 12 }).transform(
        (months) => crimeWindowMonthsSchema.parse(months ?? 12),
      ),
    }),
    positionals: z.tuple([postcodeSchema], {
      error: "expected exactly one <postcode> argument",
    }),
  })
  .transform(({ options, positionals }) => ({
    postcode: positionals[0],
    month: options.month,
    months: options.months,
  }));

export const crimeNearby = {
  description: "Fetch individual nearby crimes and map counts",
  usage: "[--month <latest|YYYY-MM>] [--months <1-12>] <postcode>",
  options: {
    month: monthOption,
    months: {
      value: "<1-12>",
      description: "Number of months ending at --month (default: 12)",
    },
  },
  help: `${postcodeArgumentHelp}

${envHelp}

${exitCodesHelp}`,
  argsSchema: nearbyArgsSchema,
  envSchema,
  async run({ args, env, signal, stdout }) {
    const data = await fetchNearbyCrime(
      clientFromEnv(env, signal),
      args.postcode,
      args.month,
      args.months,
    );
    await writeJson(stdout, data);
    return 0;
  },
} satisfies CommandDescriptor<typeof nearbyArgsSchema, typeof envSchema>;
