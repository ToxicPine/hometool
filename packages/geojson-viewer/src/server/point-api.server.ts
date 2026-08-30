import { z } from "zod";
import { intersectBounds, LONDON_BOUNDS } from "../shared/london.ts";
import type { Bounds } from "../shared/types.ts";
import {
  type FeatureStore,
  getPointFeaturesInViewport,
} from "./geojson.server.ts";

const viewportSchema = z.object({
  west: z.coerce.number().finite().min(-180).max(180),
  south: z.coerce.number().finite().min(-90).max(90),
  east: z.coerce.number().finite().min(-180).max(180),
  north: z.coerce.number().finite().min(-90).max(90),
  zoom: z.coerce.number().finite().min(0).max(24),
}).refine(({ west, east }) => west < east, {
  message: "west must be less than east",
  path: ["west"],
}).refine(({ south, north }) => south < north, {
  message: "south must be less than north",
  path: ["south"],
});

function createJsonErrorResponse(message: string, status: number): Response {
  return Response.json({ error: message }, { status });
}

export function parseViewport(
  requestUrl: string,
): { bounds: Bounds | null; zoom: number; hiddenTypes: string[] } {
  const searchParameters = new URL(requestUrl).searchParams;
  const { hide: _hide, ...viewport } = Object.fromEntries(searchParameters);
  const validationResult = viewportSchema.safeParse(viewport);
  if (!validationResult.success) {
    const issue = validationResult.error.issues[0];
    throw new Error(
      issue === undefined
        ? "invalid viewport"
        : `${issue.path.map(String).join(".") || "viewport"}: ${issue.message}`,
    );
  }
  const requestedBounds: Bounds = [
    validationResult.data.west,
    validationResult.data.south,
    validationResult.data.east,
    validationResult.data.north,
  ];
  return {
    bounds: intersectBounds(requestedBounds, LONDON_BOUNDS),
    zoom: Math.floor(validationResult.data.zoom),
    // Legend labels are arbitrary producer strings, so a hidden type that names
    // nothing in this file is not an error, it is simply nothing hidden. An
    // empty one is not nothing either: it is the untyped points.
    hiddenTypes: searchParameters.getAll("hide"),
  };
}

export function createPointViewportResponse(
  store: FeatureStore,
  requestUrl: string,
): Response {
  try {
    const { bounds, zoom, hiddenTypes } = parseViewport(requestUrl);
    return Response.json(
      bounds === null
        ? { type: "FeatureCollection", features: [] }
        : getPointFeaturesInViewport(store, bounds, zoom, hiddenTypes),
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error: unknown) {
    return createJsonErrorResponse(
      error instanceof Error ? error.message : String(error),
      400,
    );
  }
}

export function createPointDetailResponse(
  store: FeatureStore,
  id: string,
): Response {
  const detail = store.pointDetails.get(id);
  return detail === undefined
    ? createJsonErrorResponse(`unknown point id ${JSON.stringify(id)}`, 404)
    : Response.json(detail, { headers: { "Cache-Control": "no-store" } });
}
