import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import type { CrystalRoofRequestOptions } from "@hometool/crystalroof-api-client/fetch.ts";
import { type ApiResponse, callAndEmit, locationArgumentHelp } from "./api.ts";
import { environmentHelp, envSchema, exitCodesHelp } from "./env.ts";
import { locationPositional } from "./options.ts";

const locationArgsSchema = z
  .object({
    options: z.strictObject({}),
    positionals: locationPositional,
  })
  .transform(({ positionals }) => ({ location: positionals[0] }));

/**
 * A command over one of the many Crystal Roof methods that take a location
 * and nothing else. The operation is typed as the generated code writes it,
 * so a method with query parameters cannot end up here silently.
 */
export function locationCommand<Response extends ApiResponse>(
  description: string,
  invoke: (
    location: string,
    options: CrystalRoofRequestOptions,
  ) => Promise<Response>,
  notes = "",
): CommandDescriptor<typeof locationArgsSchema, typeof envSchema> {
  return {
    description,
    options: {},
    help: `${locationArgumentHelp}
${notes === "" ? "" : `\n${notes}\n`}
${environmentHelp}

${exitCodesHelp}`,
    argsSchema: locationArgsSchema,
    envSchema,
    async run(context) {
      return await callAndEmit(context, (options) =>
        invoke(context.args.location, options),
      );
    },
  };
}
