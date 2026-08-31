import {
  EXIT_NOT_FOUND,
  expectOk,
  failResponse,
  parseJsonResponse,
  request,
  type SpareroomClient,
} from "./http.ts";
import {
  type AdType,
  advertDetailResponseSchema,
  autocompleterResponseSchema,
  type ListingSummary,
  type LocationMatch,
  type SearchResponse,
  searchResponseSchema,
} from "./schemas.ts";

export async function lookupLocations(
  client: SpareroomClient,
  query: string,
  limit: number,
): Promise<LocationMatch[]> {
  const url = new URL("/autocompleter.pl", client.baseUrl);
  url.searchParams.set("format", "json");
  url.searchParams.set("campus", "off");
  url.searchParams.set("q", query);
  url.searchParams.set("limit", String(limit));
  const response = await request(client, url);
  await expectOk(response, "location lookup");
  const { list } = await parseJsonResponse(
    response,
    autocompleterResponseSchema,
    "autocompleter",
  );
  return list;
}

/** Which JSON resource serves an ad type's results. People — wanted and
 * buddy-up ads alike — live under flatmates; rooms under flatshares. */
export function resultsResource(adType: AdType): "flatshares" | "flatmates" {
  return adType === "offered" ? "flatshares" : "flatmates";
}

/**
 * Creates a server-side search from a location and filters, the same way
 * the site's own search form does, and returns its id. The redirect that
 * carries the id is read, never followed: its target is an HTML page.
 *
 * A search session is the only way SpareRoom can express every search —
 * buddy-up searches have no stateless parameter form at all — and the id
 * is what saved searches are made from.
 */
export async function createSearch(
  client: SpareroomClient,
  adType: AdType,
  where: string,
  milesFromMax: number | undefined,
  filterParams: Record<string, string>,
): Promise<string> {
  const url = new URL("/flatshare/search.pl", client.baseUrl);
  url.searchParams.set("action", "search");
  url.searchParams.set("flatshare_type", adType);
  url.searchParams.set("search", where);
  url.searchParams.set("location_type", "area");
  if (milesFromMax !== undefined) {
    url.searchParams.set("miles_from_max", String(milesFromMax));
  }
  for (const [name, value] of Object.entries(filterParams)) {
    url.searchParams.set(name, value);
  }
  const response = await request(client, url);
  const location = response.headers.get("location");
  await response.body?.cancel();
  const searchId = location === null
    ? null
    : new URL(location, client.baseUrl).searchParams.get("search_id");
  // No redirect means the form re-rendered: SpareRoom could not resolve the
  // location (or wants it disambiguated), which lookup can settle.
  if (searchId === null || searchId === "") {
    throw await failResponse(
      response,
      `SpareRoom did not recognise the search location "${where}" (try lookup to find its exact name)`,
      { exitCode: EXIT_NOT_FOUND },
    );
  }
  return searchId;
}

export type SearchQuery =
  | { searchId: string }
  | { params: Record<string, string> };

export async function fetchSearchPage(
  client: SpareroomClient,
  resource: "flatshares" | "flatmates",
  query: SearchQuery,
  page: number,
  maxPerPage: number,
): Promise<SearchResponse> {
  const url = new URL(`/${resource}`, client.apiUrl);
  url.searchParams.set("format", "json");
  if ("searchId" in query) {
    url.searchParams.set("search_id", query.searchId);
  } else {
    for (const [name, value] of Object.entries(query.params)) {
      url.searchParams.set(name, value);
    }
  }
  url.searchParams.set("page", String(page));
  url.searchParams.set("max_per_page", String(maxPerPage));
  const response = await request(client, url);
  await expectOk(response, "search");
  return await parseJsonResponse(response, searchResponseSchema, "search");
}

export async function fetchSearchPages(
  client: SpareroomClient,
  resource: "flatshares" | "flatmates",
  query: SearchQuery,
  firstPage: number,
  pageCount: number,
  maxPerPage: number,
): Promise<SearchResponse[]> {
  const pages: SearchResponse[] = [];
  for (let page = firstPage; page < firstPage + pageCount; page++) {
    const response = await fetchSearchPage(
      client,
      resource,
      query,
      page,
      maxPerPage,
    );
    pages.push(response);
    // A short page also ends the walk: some answers omit the page count
    // (the schema then says 0), and stopping on it alone would either quit
    // after one page or never quit.
    if (page >= response.pages || response.results.length < maxPerPage) {
      break;
    }
  }
  return pages;
}

/** Whether a fetched run of pages stopped short of what the last answer
 * said exists — the caller's cue to say so rather than imply completeness. */
export function pagesRemain(pages: readonly SearchResponse[]): boolean {
  const last = pages.at(-1);
  return last !== undefined && last.page < last.pages;
}

export function mergeSearchResults(
  pages: readonly SearchResponse[],
): ListingSummary[] {
  const seen = new Set<string>();
  const merged: ListingSummary[] = [];
  for (const page of pages) {
    for (const listing of page.results) {
      if (!seen.has(listing.advert_id)) {
        seen.add(listing.advert_id);
        merged.push(listing);
      }
    }
  }
  return merged;
}

export async function fetchAdvertDetail(
  client: SpareroomClient,
  advertId: string,
  adType: AdType,
) {
  const url = new URL("/flatshare/flatshare_detail.pl", client.baseUrl);
  url.searchParams.set("format", "json");
  url.searchParams.set("flatshare_id", advertId);
  url.searchParams.set("ad_type", adType);
  const response = await request(client, url);
  if (response.status === 404 || response.status === 410) {
    await failResponse(
      response,
      `advert ${advertId} does not exist or is no longer listed`,
      { exitCode: EXIT_NOT_FOUND },
    );
  }
  await expectOk(response, "advert details");
  const { advert_summary } = await parseJsonResponse(
    response,
    advertDetailResponseSchema,
    "advert details",
  );
  return advert_summary;
}
