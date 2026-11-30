import { z } from "zod";
import { intersectBounds, LONDON_BOUNDS } from "../shared/london.ts";
import type { Bounds } from "../shared/types.ts";
import {
  type FeatureStore,
  getPointFeaturesInViewport,
} from "./geojson.server.ts";
import { getFeatureStore } from "./store.server.ts";

// Number("") is 0, so z.coerce would read a blank parameter as the
// Greenwich meridian (or zoom 0); insist on an actual number first.
const numberParam = z
  .string({ message: "expected a number" })
  .refine((value) => value.trim() !== "" && !Number.isNaN(Number(value)), {
    message: "expected a number",
  })
  .transform(Number);

const viewportSchema = z
  .object({
    west: numberParam.pipe(z.number().finite().min(-180).max(180)),
    south: numberParam.pipe(z.number().finite().min(-90).max(90)),
    east: numberParam.pipe(z.number().finite().min(-180).max(180)),
    north: numberParam.pipe(z.number().finite().min(-90).max(90)),
    zoom: numberParam.pipe(z.number().finite().min(0).max(24)),
  })
  .refine(({ west, east }) => west < east, {
    message: "must be less than east",
    path: ["west"],
  })
  .refine(({ south, north }) => south < north, {
    message: "must be less than north",
    path: ["south"],
  });

/** A viewport the map can actually be asked for, or why it cannot. */
export type ViewportRequest =
  | {
      ok: true;
      /** The requested box clipped to London, or null once nothing is left. */
      bounds: Bounds | null;
      /** Floored: supercluster indexes integer zoom levels. */
      zoom: number;
      hiddenTypes: string[];
    }
  | { ok: false; message: string };

function createJsonErrorResponse(message: string, status: number): Response {
  return Response.json({ error: message }, { status });
}

/**
 * Reads `?west=…&south=…&east=…&north=…&zoom=…&hide=…` as a viewport clipped
 * to {@linkcode LONDON_BOUNDS}. Unknown query parameters are ignored.
 */
export function parseLondonViewport(requestUrl: string): ViewportRequest {
  const searchParameters = new URL(requestUrl).searchParams;
  const parsed = viewportSchema.safeParse(Object.fromEntries(searchParameters));
  if (!parsed.success) {
    return { ok: false, message: z.prettifyError(parsed.error) };
  }
  const { west, south, east, north, zoom } = parsed.data;
  return {
    ok: true,
    bounds: intersectBounds([west, south, east, north], LONDON_BOUNDS),
    zoom: Math.floor(zoom),
    // Legend labels are arbitrary producer strings, so a hidden type that names
    // nothing in this file is not an error, it is simply nothing hidden. An
    // empty one is not nothing either: it is the untyped points.
    hiddenTypes: searchParameters.getAll("hide"),
  };
}

/**
 * Runs `handler` against the loaded store. The store's failures name the file
 * that could not be read, and the framework would turn a thrown one into an
 * unlabelled 500, so they are handed to the client as a body it can show.
 */
export async function withFeatureStore(
  handler: (store: FeatureStore) => Response,
): Promise<Response> {
  let store: FeatureStore;
  try {
    store = await getFeatureStore();
  } catch (error: unknown) {
    return createJsonErrorResponse(
      error instanceof Error ? error.message : String(error),
      500,
    );
  }
  return handler(store);
}

export function createPointViewportResponse(
  store: FeatureStore,
  requestUrl: string,
): Response {
  const viewport = parseLondonViewport(requestUrl);
  // Only the viewport parse is the client's fault; a failure in the
  // clustering below is a server bug and must surface as one, not as 400.
  if (!viewport.ok) return createJsonErrorResponse(viewport.message, 400);
  const { bounds, zoom, hiddenTypes } = viewport;
  return Response.json(
    bounds === null
      ? { type: "FeatureCollection", features: [] }
      : getPointFeaturesInViewport(store, bounds, zoom, hiddenTypes),
    { headers: { "Cache-Control": "no-store" } },
  );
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
