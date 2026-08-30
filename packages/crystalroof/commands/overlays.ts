import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import * as client from "@crystalroof-client/generated/client.ts";
import type { CrystalRoofRequestOptions } from "@crystalroof-client/fetch.ts";
import { CrimeRateInRadiusOverlayV1GetParams } from "@crystalroof-client/generated/schemas/crimeRateInRadiusOverlayV1GetParams.zod.ts";
import { EnvironmentFloodRiskInRadiusOverlayV2GetParams } from "@crystalroof-client/generated/schemas/environmentFloodRiskInRadiusOverlayV2GetParams.zod.ts";
import { NoiseTransportInRadiusOverlayV1GetParams } from "@crystalroof-client/generated/schemas/noiseTransportInRadiusOverlayV1GetParams.zod.ts";
import {
  type ApiResponse,
  callAndEmit,
  environmentHelp,
  envSchema,
  locationArgumentHelp,
} from "../lib/api.ts";
import { enumValues, maybe, rawOptions, singleValue } from "../lib/args.ts";
import { locationSchema } from "../lib/location.ts";

type OverlayOperation = (
  location: string,
  params?: { variant?: string; radius?: string },
  options?: CrystalRoofRequestOptions,
) => Promise<ApiResponse>;

interface OverlaySpec {
  readonly description: string;
  readonly operation: unknown;
  readonly variants: readonly string[];
  readonly radii: readonly string[];
  readonly variantDescription: string;
}

/**
 * Crystal Roof's map overlay methods share one shape: a location plus
 * `variant` and `radius` enums. Allowed values come from the generated zod
 * schemas so they always match the OpenAPI document.
 */
function overlayCommand(spec: OverlaySpec) {
  const argsSchema = z
    .object({
      options: rawOptions(["variant", "radius"]),
      positionals: z.tuple([z.string()], {
        error: "expected exactly one <location> argument",
      }),
    })
    .transform(({ options, positionals }, ctx) => ({
      location: positionals[0],
      variant: singleValue(options.variant, "variant", ctx),
      radius: singleValue(options.radius, "radius", ctx),
    }))
    .pipe(z.object({
      location: locationSchema,
      variant: maybe(
        z.enum(spec.variants),
        `option --variant must be one of: ${spec.variants.join(", ")}`,
      ),
      radius: maybe(
        z.enum(spec.radii),
        `option --radius must be one of: ${spec.radii.join(", ")}`,
      ),
    }));

  return {
    description: spec.description,
    options: {
      variant: {
        aliases: ["v"],
        value: "<variant>",
        description: `${spec.variantDescription}: ${
          spec.variants.join(", ")
        } (default: ${spec.variants[0]})`,
      },
      radius: {
        aliases: ["r"],
        value: "<metres>",
        description: `Overlay radius around the location: ${
          spec.radii.join(", ")
        } (default: ${spec.radii[0]})`,
      },
    },
    help: `${locationArgumentHelp}

${environmentHelp}`,
    argsSchema,
    envSchema,
    async run(context) {
      const { location, variant, radius } = context.args;
      const params = {
        ...(variant === undefined ? {} : { variant }),
        ...(radius === undefined ? {} : { radius }),
      };
      return await callAndEmit(
        context,
        (options) =>
          (spec.operation as OverlayOperation)(location, params, options),
      );
    },
  } satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
}

export const overlayCrime = overlayCommand({
  description:
    "Proprietary crime rate map overlay for the area around a location",
  operation: client.crimeRateInRadiusOverlayV1Get,
  variants: enumValues(CrimeRateInRadiusOverlayV1GetParams.shape.variant),
  radii: enumValues(CrimeRateInRadiusOverlayV1GetParams.shape.radius),
  variantDescription: "Crime type",
});

export const overlayFlood = overlayCommand({
  description: "Flood risk map overlay for the area around a location",
  operation: client.environmentFloodRiskInRadiusOverlayV2Get,
  variants: enumValues(
    EnvironmentFloodRiskInRadiusOverlayV2GetParams.shape.variant,
  ),
  radii: enumValues(
    EnvironmentFloodRiskInRadiusOverlayV2GetParams.shape.radius,
  ),
  variantDescription: "Flood source",
});

export const overlayNoise = overlayCommand({
  description: "Traffic noise map overlay for the area around a location",
  operation: client.noiseTransportInRadiusOverlayV1Get,
  variants: enumValues(NoiseTransportInRadiusOverlayV1GetParams.shape.variant),
  radii: enumValues(NoiseTransportInRadiusOverlayV1GetParams.shape.radius),
  variantDescription: "Noise source",
});
