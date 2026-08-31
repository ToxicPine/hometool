import { boundingBoxParams, type BoundingBoxQuery } from "./bbox.ts";
import type { SpareroomClient } from "./http.ts";
import { fetchAllSearchPages } from "./search_api.ts";
import type { SearchResponse } from "./schemas.ts";

export async function fetchBoxSearches(
  client: SpareroomClient,
  boxes: readonly BoundingBoxQuery[],
  filterParams: Readonly<Record<string, string>>,
  pageSize: number,
): Promise<SearchResponse[]> {
  const allPages: SearchResponse[] = [];
  for (const box of boxes) {
    const pages = await fetchAllSearchPages(
      client,
      "flatshares",
      { params: { ...boundingBoxParams(box), ...filterParams } },
      pageSize,
    );
    allPages.push(...pages);
  }
  return allPages;
}
