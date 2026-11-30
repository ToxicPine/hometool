import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import * as client from "@hometool/crystalroof-api-client/generated/client.ts";
import { CrimeRateInRadiusOverlayV1GetParams } from "@hometool/crystalroof-api-client/generated/schemas/crimeRateInRadiusOverlayV1GetParams.zod.ts";
import { EnvironmentFloodRiskInRadiusOverlayV2GetParams } from "@hometool/crystalroof-api-client/generated/schemas/environmentFloodRiskInRadiusOverlayV2GetParams.zod.ts";
import { NoiseTransportInRadiusOverlayV1GetParams } from "@hometool/crystalroof-api-client/generated/schemas/noiseTransportInRadiusOverlayV1GetParams.zod.ts";
import {
  callAndEmit,
  type GeneratedOperation,
  locationArgumentHelp,
  type QueryParams,
} from "../lib/api.ts";
import { environmentHelp, envSchema, exitCodesHelp } from "../lib/env.ts";
import {
  generatedEnumOption,
  generatedEnumValues,
  givenParams,
  locationPositional,
} from "../lib/options.ts";

interface OverlaySpec<Params extends QueryParams> {
  readonly description: string;
  readonly operation: GeneratedOperation<Params>;
  readonly variants: readonly string[];
  readonly radii: readonly string[];
  readonly variantDescription: string;
}

/**
 * Crystal Roof's map overlay methods share one shape: a location plus
 * `variant` and `radius` enums. Allowed values come from the generated zod
 * schemas so they always match the OpenAPI document.
 */
function overlayCommand<Params extends QueryParams>(spec: OverlaySpec<Params>) {
  const argsSchema = z
    .object({
      options: z.strictObject({
        variant: generatedEnumOption("variant", spec.variants),
        radius: generatedEnumOption("radius", spec.radii),
      }),
      positionals: locationPositional,
    })
    .transform(({ options, positionals }) => ({
      location: positionals[0],
      variant: options.variant,
      radius: options.radius,
    }));

  return {
    description: spec.description,
    options: {
      variant: {
        aliases: ["v"],
        value: "<variant>",
        description: `${spec.variantDescription}: ${spec.variants.join(
          ", ",
        )} (default: ${spec.variants[0]})`,
      },
      radius: {
        aliases: ["r"],
        value: "<metres>",
        description: `Overlay radius around the location: ${spec.radii.join(
          ", ",
        )} (default: ${spec.radii[0]})`,
      },
    },
    help: `${locationArgumentHelp}

${environmentHelp}

${exitCodesHelp}`,
    argsSchema,
    envSchema,
    async run(context) {
      const { location, variant, radius } = context.args;
      return await callAndEmit(context, (options) =>
        spec.operation(location, givenParams({ variant, radius }), options),
      );
    },
  } satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
}

export const overlayCrime = overlayCommand({
  description:
    "Proprietary crime rate map overlay for the area around a location",
  operation: client.crimeRateInRadiusOverlayV1Get,
  variants: generatedEnumValues(
    CrimeRateInRadiusOverlayV1GetParams.shape.variant,
  ),
  radii: generatedEnumValues(CrimeRateInRadiusOverlayV1GetParams.shape.radius),
  variantDescription: "Crime type",
});

export const overlayFlood = overlayCommand({
  description: "Flood risk map overlay for the area around a location",
  operation: client.environmentFloodRiskInRadiusOverlayV2Get,
  variants: generatedEnumValues(
    EnvironmentFloodRiskInRadiusOverlayV2GetParams.shape.variant,
  ),
  radii: generatedEnumValues(
    EnvironmentFloodRiskInRadiusOverlayV2GetParams.shape.radius,
  ),
  variantDescription: "Flood source",
});

export const overlayNoise = overlayCommand({
  description: "Traffic noise map overlay for the area around a location",
  operation: client.noiseTransportInRadiusOverlayV1Get,
  variants: generatedEnumValues(
    NoiseTransportInRadiusOverlayV1GetParams.shape.variant,
  ),
  radii: generatedEnumValues(
    NoiseTransportInRadiusOverlayV1GetParams.shape.radius,
  ),
  variantDescription: "Noise source",
});
