import {
  EXIT_NOT_FOUND,
  expectOk,
  parseJsonResponse,
  request,
  type SpareroomClient,
  SpareroomError,
} from "./http.ts";
import {
  type AdType,
  adTypes,
  type SavedSearch,
  savedSearchesResponseSchema,
} from "./schemas.ts";

// Saved searches are search sessions the account holds onto: creating one
// names an existing search_id, and the saved id is that same search_id.

async function fetchSavedSearchesOfType(
  client: SpareroomClient,
  searchType: AdType,
): Promise<SavedSearch[]> {
  const url = new URL("/flatshare/savesearch.pl", client.baseUrl);
  url.searchParams.set("format", "json");
  url.searchParams.set("search_type", searchType);
  const response = await request(client, url);
  await expectOk(response, "saved search listing");
  const { saved_searches } = await parseJsonResponse(
    response,
    savedSearchesResponseSchema,
    "saved searches",
  );
  return saved_searches;
}

/** Every saved search on the account, across the three ad types. */
export async function listSavedSearches(
  client: SpareroomClient,
): Promise<SavedSearch[]> {
  const all: SavedSearch[] = [];
  const seen = new Set<string>();
  for (const searchType of adTypes) {
    for (
      const savedSearch of await fetchSavedSearchesOfType(
        client,
        searchType,
      )
    ) {
      // wanted and buddyup listings overlap, both being people searches
      if (!seen.has(savedSearch.search_id)) {
        seen.add(savedSearch.search_id);
        all.push(savedSearch);
      }
    }
  }
  return all;
}

export function requireNameAvailable(
  savedSearches: readonly SavedSearch[],
  name: string,
): void {
  if (savedSearches.some((savedSearch) => savedSearch.search_name === name)) {
    throw new SpareroomError(
      `a saved search named "${name}" already exists (saved-search-delete it first, or pick another name)`,
    );
  }
}

/** Finds one saved search by name or id, never guessing among several. */
export function findSavedSearch(
  savedSearches: readonly SavedSearch[],
  selector: string,
): SavedSearch {
  const matches = savedSearches.filter((savedSearch) =>
    savedSearch.search_id === selector || savedSearch.search_name === selector
  );
  if (matches.length === 1) {
    return matches[0];
  }
  if (matches.length === 0) {
    throw new SpareroomError(
      `no saved search is named "${selector}" (saved-search-list shows them)`,
      { exitCode: EXIT_NOT_FOUND },
    );
  }
  throw new SpareroomError(
    `${matches.length} saved searches are named "${selector}"; use the search_id instead`,
  );
}

export interface AlertPreferences {
  daily: boolean;
  instant: boolean;
}

// Both mutations answer with the updated saved-search listing, which is a
// better receipt than any status flag: the outcome is read off it, so a
// 200-with-error body (or a write that silently did nothing) cannot pass
// for success.

/**
 * Names a search session, making it a saved search. Alert preferences are
 * set in the same request — SpareRoom would otherwise apply its own
 * defaults, which include daily emails.
 */
export async function createSavedSearch(
  client: SpareroomClient,
  searchId: string,
  searchType: AdType,
  name: string,
  alerts: AlertPreferences,
): Promise<void> {
  const url = new URL("/flatshare/savesearch.pl", client.baseUrl);
  url.searchParams.set("format", "json");
  url.searchParams.set("search_id", searchId);
  url.searchParams.set("search_type", searchType);
  url.searchParams.set("search_name", name);
  url.searchParams.set("override_default_alert_preferences", "Y");
  if (alerts.daily) {
    url.searchParams.set("emailnotify", "Y");
  }
  if (alerts.instant) {
    url.searchParams.set("emailnotify_justin", "Y");
  }
  const response = await request(client, url);
  await expectOk(response, "saved search creation");
  const { saved_searches } = await parseJsonResponse(
    response,
    savedSearchesResponseSchema,
    "saved search creation",
  );
  if (!saved_searches.some((saved) => saved.search_name === name)) {
    throw new SpareroomError(
      `SpareRoom did not save the search: "${name}" is missing from the listing it answered with`,
    );
  }
}

export async function deleteSavedSearch(
  client: SpareroomClient,
  savedSearch: SavedSearch,
): Promise<void> {
  const url = new URL("/flatshare/savesearch.pl", client.baseUrl);
  url.searchParams.set("format", "json");
  url.searchParams.set("search_id", savedSearch.search_id);
  url.searchParams.set("search_type", savedSearch.search_type);
  url.searchParams.set("delete", "1");
  const response = await request(client, url);
  await expectOk(response, "saved search deletion");
  const { saved_searches } = await parseJsonResponse(
    response,
    savedSearchesResponseSchema,
    "saved search deletion",
  );
  if (
    saved_searches.some((saved) => saved.search_id === savedSearch.search_id)
  ) {
    throw new SpareroomError(
      `SpareRoom did not delete the search: ${savedSearch.search_id} is still in the listing it answered with`,
    );
  }
}
