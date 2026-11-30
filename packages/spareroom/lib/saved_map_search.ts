import {
  boundingBoxParams,
  type BoundingBoxQuery,
  expandBoundingBoxToAspect,
} from "./bbox.ts";
import {
  EXIT_NOT_FOUND,
  type SpareroomClient,
  SpareroomError,
} from "./http.ts";
import {
  type AlertPreferences,
  createSavedSearch,
  deleteSavedSearch,
} from "./saved_search_api.ts";
import { savedSearchPartName } from "./saved_search_group.ts";
import { copySearch, createSearch, fetchSearchPage } from "./search_api.ts";
import type { SearchResponse } from "./schemas.ts";

// search_copy_n_edit.pl normalises map bounds to the website's desktop
// viewport. HAR probes give a 1.609:1 longitude/latitude span. Padding to that
// ratio, plus a small rounding margin, prevents it cutting off a box edge.
const MAP_VIEWPORT_ASPECT_RATIO = 1.61;
const MAP_VIEWPORT_MARGIN = 1.01;
const MAX_VIEWPORT_ATTEMPTS = 3;

async function createSeedSearch(
  client: SpareroomClient,
  candidates: readonly string[],
  filterParams: Readonly<Record<string, string>>,
): Promise<string> {
  for (const location of candidates) {
    try {
      return await createSearch(
        client,
        "offered",
        location,
        undefined,
        filterParams,
      );
    } catch (error: unknown) {
      if (
        !(error instanceof SpareroomError) ||
        error.exitCode !== EXIT_NOT_FOUND
      ) {
        throw error;
      }
    }
  }
  throw new SpareroomError(
    "SpareRoom returned no nearby place name from which to create the saved map searches",
    { exitCode: EXIT_NOT_FOUND },
  );
}

function seedLocationsOf(pages: readonly SearchResponse[]): string[] {
  const locations = pages.flatMap((page) => [
    ...(page.location_info?.gs_ids.map(({ gs_name }) => gs_name) ?? []),
    ...page.results.flatMap(({ neighbourhood_name, postcode }) =>
      [neighbourhood_name, postcode].filter(
        (value): value is string => value !== undefined && value.length > 0,
      ),
    ),
  ]);
  return [...new Set(locations)];
}

function savedMapBoxQuery(box: BoundingBoxQuery): BoundingBoxQuery {
  const expanded = expandBoundingBoxToAspect(box, MAP_VIEWPORT_ASPECT_RATIO);
  return {
    ...expanded,
    latitudeDelta: expanded.latitudeDelta * MAP_VIEWPORT_MARGIN,
    longitudeDelta: expanded.longitudeDelta * MAP_VIEWPORT_MARGIN,
  };
}

export function savedMapBoxParams(
  box: BoundingBoxQuery,
): Record<string, string> {
  return boundingBoxParams(savedMapBoxQuery(box));
}

function containsBox(
  container: BoundingBoxQuery,
  source: BoundingBoxQuery,
): boolean {
  return (
    Math.abs(container.latitude - source.latitude) * 2 + source.latitudeDelta <=
      container.latitudeDelta &&
    Math.abs(container.longitude - source.longitude) * 2 +
      source.longitudeDelta <=
      container.longitudeDelta
  );
}

async function copiedSearchBox(
  client: SpareroomClient,
  searchId: string,
): Promise<BoundingBoxQuery> {
  const page = await fetchSearchPage(client, "flatshares", { searchId }, 1, 1);
  const location = page.location_info;
  const values = [
    location?.latitude,
    location?.longitude,
    location?.latitude_delta,
    location?.longitude_delta,
  ].map(Number);
  const [latitude, longitude, latitudeDelta, longitudeDelta] = values;
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    !(latitudeDelta > 0) ||
    !(longitudeDelta > 0)
  ) {
    throw new SpareroomError(
      "SpareRoom did not return usable bounds for a copied map search",
    );
  }
  return { latitude, longitude, latitudeDelta, longitudeDelta };
}

async function createBoxSearch(
  client: SpareroomClient,
  seedSearchId: string,
  source: BoundingBoxQuery,
): Promise<string> {
  let requested = savedMapBoxQuery(source);
  for (let attempt = 1; attempt <= MAX_VIEWPORT_ATTEMPTS; attempt++) {
    const searchId = await copySearch(
      client,
      seedSearchId,
      boundingBoxParams(requested),
    );
    const actual = await copiedSearchBox(client, searchId);
    if (containsBox(actual, source)) {
      return searchId;
    }
    const requiredLatitude =
      source.latitudeDelta + Math.abs(actual.latitude - source.latitude) * 2;
    const requiredLongitude =
      source.longitudeDelta + Math.abs(actual.longitude - source.longitude) * 2;
    const scale =
      Math.max(
        requiredLatitude / actual.latitudeDelta,
        requiredLongitude / actual.longitudeDelta,
      ) * MAP_VIEWPORT_MARGIN;
    requested = {
      ...requested,
      latitudeDelta: requested.latitudeDelta * scale,
      longitudeDelta: requested.longitudeDelta * scale,
    };
  }
  throw new SpareroomError(
    "SpareRoom repeatedly clipped a copied map search below its source box",
  );
}

async function rollbackSavedParts(
  client: SpareroomClient,
  saved: readonly { searchId: string; name: string }[],
): Promise<number> {
  let failures = 0;
  for (const { searchId, name } of [...saved].reverse()) {
    try {
      await deleteSavedSearch(client, {
        search_id: searchId,
        search_name: name,
        search_type: "offered",
      });
    } catch {
      failures++;
    }
  }
  return failures;
}

/**
 * Materialises and names one server-side search per box. Search sessions are
 * prepared before the first account mutation; a failed multipart save removes
 * every part already created whenever SpareRoom permits it.
 */
export async function saveMapSearches(
  client: SpareroomClient,
  name: string,
  boxes: readonly BoundingBoxQuery[],
  searchPages: readonly SearchResponse[],
  filterParams: Readonly<Record<string, string>>,
  alerts: AlertPreferences,
): Promise<void> {
  const seedSearchId = await createSeedSearch(
    client,
    seedLocationsOf(searchPages),
    filterParams,
  );
  const searchIds: string[] = [];
  for (const box of boxes) {
    searchIds.push(await createBoxSearch(client, seedSearchId, box));
  }

  const saved: { searchId: string; name: string }[] = [];
  try {
    for (const [index, searchId] of searchIds.entries()) {
      const partName = savedSearchPartName(name, index, searchIds.length);
      await createSavedSearch(client, searchId, "offered", partName, alerts);
      saved.push({ searchId, name: partName });
    }
  } catch (error: unknown) {
    const cleanupFailures = await rollbackSavedParts(client, saved);
    if (cleanupFailures > 0) {
      throw new SpareroomError(
        `saving the multipart search failed, and ${cleanupFailures} already-created part(s) could not be removed`,
        { cause: error },
      );
    }
    throw error;
  }
}
