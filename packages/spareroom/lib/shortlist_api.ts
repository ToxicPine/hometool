import {
  expectOk,
  parseJsonResponse,
  request,
  type SpareroomClient,
} from "./http.ts";
import {
  type AdType,
  type ListingSummary,
  searchResponseSchema,
  shortlistMutationResponseSchema,
} from "./schemas.ts";

export async function mutateShortlist(
  client: SpareroomClient,
  operation: "add" | "remove",
  advertId: string,
  adType: AdType,
): Promise<void> {
  const url = new URL("/flatshare/shortlist.pl", client.baseUrl);
  url.searchParams.set("format", "json");
  url.searchParams.set("function", operation);
  url.searchParams.set("flatshare_id", advertId);
  url.searchParams.set("flatshare_type", adType);
  const response = await request(client, url);
  await expectOk(response, `shortlist ${operation}`);
  await parseJsonResponse(
    response,
    shortlistMutationResponseSchema,
    `shortlist ${operation}`,
  );
}

const SHORTLIST_PAGE_SIZE = 100;

/** The saved ads, served by the site's own results API filtered to the
 * shortlist, walking every page. An empty shortlist answers without a
 * results array (or pagination fields) at all. */
export async function listShortlist(
  client: SpareroomClient,
): Promise<ListingSummary[]> {
  const listings: ListingSummary[] = [];
  for (let page = 1; ; page++) {
    const url = new URL("/flatshare/api.pl", client.baseUrl);
    url.searchParams.set("format", "json");
    url.searchParams.set("filter", "shortlist");
    url.searchParams.set("max_per_page", String(SHORTLIST_PAGE_SIZE));
    url.searchParams.set("page", String(page));
    const response = await request(client, url);
    await expectOk(response, "shortlist listing");
    const parsed = await parseJsonResponse(
      response,
      searchResponseSchema,
      "shortlist",
    );
    listings.push(...parsed.results);
    if (page >= parsed.pages || parsed.results.length < SHORTLIST_PAGE_SIZE) {
      return listings;
    }
  }
}
