// Foursquare labels are hierarchies written as "Retail > Food and Beverage
// Retail > Supermarket". Everything here treats them as the path they are
// rather than as text, which is what makes a filter mean what it says: matching
// on raw substrings quietly turns "Pub" into Publisher and "Park" into Parking.

function segments(label: string): string[] {
  return label
    .split(">")
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part.length > 0);
}

/**
 * A query matches when its segments appear consecutively in the label's, so
 * granularity is chosen by how much of the path you name: "Dining and Drinking"
 * takes the whole branch, "Dining and Drinking > Bar" takes that subtree, and
 * "Bar" takes any level named exactly Bar — never Barbershop.
 */
export function matchesCategory(label: string, query: string): boolean {
  const wanted = segments(query);
  if (wanted.length === 0) {
    return false;
  }
  const path = segments(label);
  for (let start = 0; start + wanted.length <= path.length; start++) {
    let all = true;
    for (let i = 0; i < wanted.length && all; i++) {
      all = path[start + i] === wanted[i];
    }
    if (all) {
      return true;
    }
  }
  return false;
}

export interface CategoryTree {
  [segment: string]: CategoryTree;
}

function defaultTitleCase(label: string): string {
  // Keep Foursquare's deliberate display casing when it has one. Older or
  // custom indexes sometimes carry an all-lowercase/all-uppercase branch;
  // those get a readable default at the point where `type` originates.
  if (
    label !== label.toLocaleLowerCase() &&
    label !== label.toLocaleUpperCase()
  ) {
    return label;
  }
  return label
    .toLocaleLowerCase()
    .replace(/(^|[\s/&(+\-])\p{L}/gu, (match) => match.toLocaleUpperCase());
}

/**
 * The labels rebuilt into the hierarchy they describe. Foursquare publishes no
 * machine-readable taxonomy — only interactive lookup pages — so the vocabulary
 * an index can actually be filtered on is the one derived from its own labels.
 * Every path through this tree is a valid --category argument.
 */
export function categoryTree(labels: readonly string[]): CategoryTree {
  const root: CategoryTree = {};
  for (const label of labels) {
    let node = root;
    for (const segment of label.split(">").map((part) => part.trim())) {
      if (segment.length > 0) {
        node = node[segment] ??= {};
      }
    }
  }
  return root;
}

/**
 * The top of the hierarchy, which is the bucket a legend can hold: one index
 * carries hundreds of leaves but only about ten branches.
 */
export function topLevelCategory(
  labels: readonly string[],
): string | undefined {
  const branch = labels[0]?.split(">")[0].trim();
  return branch === undefined || branch.length === 0
    ? undefined
    : defaultTitleCase(branch);
}
