import { extractPageModel } from "./page_model.ts";
import {
  EXIT_NOT_FOUND,
  expectOk,
  failResponse,
  parseJsonResponse,
  request,
  type RightmoveClient,
  RightmoveError,
} from "./http.ts";
import {
  type ListingSummary,
  type LocationMatch,
  type PropertyDetails,
  propertyPageModelSchema,
  type SearchResponse,
  searchResponseSchema,
  typeaheadResponseSchema,
} from "./schemas.ts";

export type Channel = "BUY" | "RENT";

export interface SearchFilters {
  minPrice?: number;
  maxPrice?: number;
  minBedrooms?: number;
  maxBedrooms?: number;
  propertyTypes?: readonly string[];
  radius?: number;
  maxDaysSinceAdded?: number;
  includeSSTC?: boolean;
  includeLetAgreed?: boolean;
  mustHave?: readonly string[];
  dontShow?: readonly string[];
  keywords?: readonly string[];
  sortType?: number;
}

export async function lookupLocations(
  client: RightmoveClient,
  query: string,
  limit: number,
): Promise<LocationMatch[]> {
  const url = new URL("/typeahead", client.typeaheadUrl);
  url.searchParams.set("query", query);
  url.searchParams.set("limit", String(limit));
  url.searchParams.set("exclude", "STREET");
  const response = await request(client, url, "application/json");
  await expectOk(response, "location lookup");
  const { matches } = await parseJsonResponse(
    response,
    typeaheadResponseSchema,
    "typeahead",
  );
  return matches;
}

function setFilterParams(url: URL, filters: SearchFilters): void {
  const scalars: Record<string, number | undefined> = {
    sortType: filters.sortType,
    minPrice: filters.minPrice,
    maxPrice: filters.maxPrice,
    minBedrooms: filters.minBedrooms,
    maxBedrooms: filters.maxBedrooms,
    maxDaysSinceAdded: filters.maxDaysSinceAdded,
  };
  for (const [name, value] of Object.entries(scalars)) {
    if (value !== undefined) {
      url.searchParams.set(name, String(value));
    }
  }
  if (filters.radius !== undefined) {
    // The site sends whole and half miles with one decimal ("0.0", "3.0") but
    // the quarter mile as "0.25" — toFixed(1) would corrupt it to "0.3".
    url.searchParams.set(
      "radius",
      Number.isInteger(filters.radius * 2)
        ? filters.radius.toFixed(1)
        : String(filters.radius),
    );
  }
  const lists: Record<string, readonly string[] | undefined> = {
    propertyTypes: filters.propertyTypes,
    mustHave: filters.mustHave,
    dontShow: filters.dontShow,
    keywords: filters.keywords,
  };
  for (const [name, values] of Object.entries(lists)) {
    if (values !== undefined && values.length > 0) {
      url.searchParams.set(name, values.join(","));
    }
  }
  // each channel has its own name for "show me the ones already spoken for";
  // the form the site's own forms post (_includeSSTC=on) is ignored by the API
  if (filters.includeSSTC === true) {
    url.searchParams.set("includeSSTC", "true");
  }
  if (filters.includeLetAgreed === true) {
    url.searchParams.set("includeLetAgreed", "true");
  }
}

export async function searchListings(
  client: RightmoveClient,
  locationIdentifier: string,
  channel: Channel,
  index: number,
  filters: SearchFilters,
): Promise<SearchResponse> {
  const url = new URL("/api/property-search/listing/search", client.baseUrl);
  url.searchParams.set("locationIdentifier", locationIdentifier);
  url.searchParams.set("channel", channel);
  url.searchParams.set("index", String(index));
  setFilterParams(url, filters);
  const response = await request(client, url, "application/json");
  if (response.status === 400) {
    await failResponse(
      response,
      "Rightmove rejected the search (unknown location identifier or invalid parameters)",
      { exitCode: EXIT_NOT_FOUND },
    );
  }
  await expectOk(response, "search");
  return await parseJsonResponse(response, searchResponseSchema, "search");
}

export const SEARCH_PAGE_SIZE = 24;

// Pages are requested by result index, not page number.
export async function fetchSearchPages(
  client: RightmoveClient,
  locationIdentifier: string,
  channel: Channel,
  firstPage: number,
  pageCount: number,
  filters: SearchFilters,
): Promise<SearchResponse[]> {
  const pages: SearchResponse[] = [];
  for (let page = firstPage; page < firstPage + pageCount; page++) {
    const response = await searchListings(
      client,
      locationIdentifier,
      channel,
      (page - 1) * SEARCH_PAGE_SIZE,
      filters,
    );
    pages.push(response);
    if (
      response.pagination.next === undefined ||
      page >= response.pagination.total
    ) {
      break;
    }
  }
  return pages;
}

export function mergeSearchResults(
  pages: readonly SearchResponse[],
): ListingSummary[] {
  const seen = new Set<number>();
  const merged: ListingSummary[] = [];
  for (const page of pages) {
    for (const property of page.properties) {
      if (!seen.has(property.id)) {
        seen.add(property.id);
        merged.push(property);
      }
    }
  }
  return merged;
}

export async function fetchPropertyDetails(
  client: RightmoveClient,
  propertyId: number,
): Promise<PropertyDetails> {
  const url = new URL(`/properties/${propertyId}`, client.baseUrl);
  const response = await request(client, url, "text/html");
  if (response.status === 404 || response.status === 410) {
    await failResponse(
      response,
      `property ${propertyId} does not exist or is no longer listed`,
      { exitCode: EXIT_NOT_FOUND },
    );
  }
  await expectOk(response, "property details");
  const html = await response.text();
  let model: unknown;
  try {
    model = extractPageModel(html);
  } catch (error) {
    throw new RightmoveError(
      `could not read property page: ${
        error instanceof Error ? error.message : String(error)
      }`,
      { status: response.status },
    );
  }
  const parsed = propertyPageModelSchema.safeParse(model);
  if (!parsed.success) {
    throw new RightmoveError(
      `Rightmove returned an unexpected property details shape: ${
        parsed.error.issues[0]?.message ?? "unknown issue"
      }`,
      { status: response.status },
    );
  }
  return parsed.data.propertyData;
}
