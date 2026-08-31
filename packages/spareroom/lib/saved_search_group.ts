import { stringOption } from "@hometool/misc/options";
import { z } from "zod";
import { EXIT_NOT_FOUND, SpareroomError } from "./http.ts";
import type { SavedSearch } from "./schemas.ts";

// SpareRoom stores one saved search per bounding box. A slash-number suffix
// lets the CLI present several physical searches as one logical map search,
// matching the convention used for multipart Rightmove perimeters.
const PART_SEPARATOR = "/";

export function savedSearchPartName(
  name: string,
  index: number,
  total: number,
): string {
  return total === 1 ? name : `${name}${PART_SEPARATOR}${index + 1}`;
}

function splitPartName(
  wireName: string,
): { name: string; part: number | null } {
  const separator = wireName.lastIndexOf(PART_SEPARATOR);
  if (separator > 0) {
    const suffix = wireName.slice(separator + 1);
    if (/^\d+$/.test(suffix)) {
      return { name: wireName.slice(0, separator), part: Number(suffix) };
    }
  }
  return { name: wireName, part: null };
}

export function savedSearchNameOption(flag: string) {
  const schema = z
    .string()
    .min(1, { error: `option --${flag} must not be empty` })
    .refine((name) => !name.includes(PART_SEPARATOR), {
      error:
        `option --${flag} must not contain "${PART_SEPARATOR}" (reserved for multipart map searches)`,
    })
    .refine((name) => !/^\d+$/.test(name), {
      error:
        `option --${flag} must not be purely numeric (saved-search-delete treats digits as a search_id)`,
    });
  return stringOption(flag).pipe(schema.optional());
}

export interface SavedSearchGroup {
  name: string;
  partIds: string[];
  searches: SavedSearch[];
}

export function assembleSavedSearchGroups(
  searches: readonly SavedSearch[],
): SavedSearchGroup[] {
  const grouped = Map.groupBy(
    searches,
    (search) => splitPartName(search.search_name).name,
  );
  return [...grouped.entries()].map(([name, members]) => {
    members.sort((a, b) =>
      (splitPartName(a.search_name).part ?? 0) -
      (splitPartName(b.search_name).part ?? 0)
    );
    return {
      name,
      partIds: members.map(({ search_id }) => search_id),
      searches: members,
    };
  });
}

export function requireNameAvailable(
  savedSearches: readonly SavedSearch[],
  name: string,
): void {
  if (
    savedSearches.some((search) =>
      splitPartName(search.search_name).name === name
    )
  ) {
    throw new SpareroomError(
      `a saved search named "${name}" already exists (saved-search-delete it first, or pick another name)`,
    );
  }
}

/** Resolves a logical name, while ids and explicit part names stay granular. */
export function findSavedSearchGroup(
  savedSearches: readonly SavedSearch[],
  selector: string,
): SavedSearch[] {
  const byId = savedSearches.find(({ search_id }) => search_id === selector);
  if (byId !== undefined) {
    return [byId];
  }
  if (selector.includes(PART_SEPARATOR)) {
    const byPartName = savedSearches.filter(({ search_name }) =>
      search_name === selector
    );
    if (byPartName.length === 1) {
      return byPartName;
    }
  }
  const group = assembleSavedSearchGroups(savedSearches).find(({ name }) =>
    name === selector
  );
  if (group !== undefined) {
    return group.searches;
  }
  throw new SpareroomError(
    `no saved search is named "${selector}" (saved-search-list shows them)`,
    { exitCode: EXIT_NOT_FOUND },
  );
}
