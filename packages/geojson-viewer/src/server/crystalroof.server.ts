import {
  clientFromEnv,
  type Env,
  envSchema,
} from "../../../crystalroof-client/lib/env.ts";
import {
  crystalRoofDatasetSummaries,
  type CrystalRoofDatasetSummary,
  crystalRoofMetricDefinition,
} from "../shared/crystalroof.ts";

const ENV_KEYS = [
  "CRYSTALROOF_CLIENT_API_URL",
  "CRYSTALROOF_CLIENT_SITE_URL",
  "CRYSTALROOF_CLIENT_USER_AGENT",
  "CRYSTALROOF_CLIENT_AWS_WAF_TOKEN",
] as const;

const BASE_LAYER_PATHS = {
  "base-full": { path: "osm_uk_full/v4", extension: "jpeg" },
  "base-grey": { path: "osm_uk_grey/v4", extension: "jpeg" },
  labels: { path: "places/v4", extension: "png" },
} as const;

type BaseLayerId = keyof typeof BASE_LAYER_PATHS;

interface TileCoordinates {
  z: number;
  x: number;
  y: number;
}

let cachedCrimeMonth:
  | { siteOrigin: string; month: string; expiresAt: number }
  | undefined;
let pendingCrimeMonth:
  | { siteOrigin: string; promise: Promise<string> }
  | undefined;

function configuredEnv(): Env | null {
  const raw = Object.fromEntries(
    ENV_KEYS.map((key) => [key, Deno.env.get(key)]),
  );
  // The client package has defaults for its CLI, but the viewer is optional:
  // showing its control only after all four explicit values are present makes
  // a half-copied browser session indistinguishable from no integration.
  if (ENV_KEYS.some((key) => raw[key] === undefined || raw[key] === "")) {
    return null;
  }
  const parsed = envSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export function configuredCrystalRoofDatasets():
  | readonly CrystalRoofDatasetSummary[]
  | undefined {
  return configuredEnv() === null ? undefined : crystalRoofDatasetSummaries();
}

function errorResponse(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

function tileCoordinates(
  zValue: string,
  xValue: string,
  yValue: string,
): TileCoordinates | null {
  const values = [zValue, xValue, yValue];
  if (values.some((value) => !/^\d+$/.test(value))) return null;
  const [z, x, y] = values.map(Number);
  if (z === undefined || x === undefined || y === undefined || z > 20) {
    return null;
  }
  const tileCount = 2 ** z;
  return x < tileCount && y < tileCount ? { z, x, y } : null;
}

function isBaseLayerId(layer: string): layer is BaseLayerId {
  return Object.hasOwn(BASE_LAYER_PATHS, layer);
}

async function credentialedFetch(
  env: Env,
  url: URL,
  accept: string,
): Promise<Response> {
  const client = clientFromEnv(env, AbortSignal.timeout(15_000));
  if (url.origin !== new URL(client.siteUrl).origin) {
    throw new Error(
      `refusing to send the CrystalRoof session to ${url.origin}`,
    );
  }
  return await fetch(url, {
    headers: {
      accept,
      cookie: `aws-waf-token=${client.wafToken}`,
      referer: client.siteUrl.replace(/\/+$/, "") + "/",
      "user-agent": client.userAgent,
    },
    redirect: "manual",
    signal: client.signal,
  });
}

async function currentCrimeMonth(env: Env): Promise<string> {
  const siteOrigin = new URL(env.CRYSTALROOF_CLIENT_SITE_URL).origin;
  if (
    cachedCrimeMonth !== undefined &&
    cachedCrimeMonth.siteOrigin === siteOrigin &&
    cachedCrimeMonth.expiresAt > Date.now()
  ) {
    return cachedCrimeMonth.month;
  }
  if (pendingCrimeMonth?.siteOrigin === siteOrigin) {
    return await pendingCrimeMonth.promise;
  }

  const promise = (async () => {
    const url = new URL(
      "/report/country/uk/crime",
      env.CRYSTALROOF_CLIENT_SITE_URL,
    );
    const response = await credentialedFetch(env, url, "text/html");
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`crime report returned HTTP ${response.status}`);
    }
    const html = await response.text();
    const month = /"latestAvailableMonth":"(\d{4}-\d{2})"/.exec(html)?.[1];
    if (month === undefined) {
      throw new Error("crime report did not expose its latest map month");
    }
    cachedCrimeMonth = {
      siteOrigin,
      month,
      expiresAt: Date.now() + 60 * 60 * 1_000,
    };
    return month;
  })();
  pendingCrimeMonth = { siteOrigin, promise };
  try {
    return await promise;
  } finally {
    if (pendingCrimeMonth?.promise === promise) pendingCrimeMonth = undefined;
  }
}

async function layerDescriptor(
  env: Env,
  layer: string,
): Promise<{ path: string; extension: "jpeg" | "png" }> {
  if (isBaseLayerId(layer)) return BASE_LAYER_PATHS[layer];
  const metric = crystalRoofMetricDefinition(layer);
  if (metric === undefined) throw new Error("unknown CrystalRoof map layer");
  let path = metric.pathTemplate;
  if (path.includes("$crimeMonth")) {
    const month = (await currentCrimeMonth(env)).replace("-", "_");
    path = path.replace("$crimeMonth", month);
  }
  return { path, extension: "png" };
}

export async function createCrystalRoofTileResponse(
  layerValue: string,
  zValue: string,
  xValue: string,
  yValue: string,
): Promise<Response> {
  const env = configuredEnv();
  if (env === null) {
    return errorResponse(503, "CrystalRoof map layers are not configured");
  }
  if (
    !isBaseLayerId(layerValue) &&
    crystalRoofMetricDefinition(layerValue) === undefined
  ) {
    return errorResponse(404, "unknown CrystalRoof map layer");
  }
  const coordinates = tileCoordinates(zValue, xValue, yValue);
  if (coordinates === null) {
    return errorResponse(400, "invalid map tile coordinates");
  }

  try {
    const descriptor = await layerDescriptor(env, layerValue);
    const { z, x, y } = coordinates;
    const url = new URL(
      `/layers/${descriptor.path}/${z}/${x}/${y}.${descriptor.extension}`,
      env.CRYSTALROOF_CLIENT_SITE_URL,
    );
    const response = await credentialedFetch(env, url, "image/*");
    if (!response.ok) {
      await response.body?.cancel();
      const status = response.status === 401 || response.status === 403
        ? 502
        : response.status;
      return errorResponse(
        status,
        `CrystalRoof rejected tile ${layerValue} with HTTP ${response.status}`,
      );
    }
    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.startsWith("image/")) {
      await response.body?.cancel();
      return errorResponse(502, "CrystalRoof returned a non-image tile");
    }
    return new Response(response.body, {
      headers: {
        "cache-control": "private, max-age=3600",
        "content-type": contentType,
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return errorResponse(502, `CrystalRoof tile request failed: ${message}`);
  }
}
