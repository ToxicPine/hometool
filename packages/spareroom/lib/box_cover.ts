import area from "@turf/area";
import intersect from "@turf/intersect";
import type {
  Feature,
  FeatureCollection,
  MultiPolygon,
  Polygon,
  Position,
} from "geojson";
import { SpareroomError } from "./http.ts";

export interface Rectangle {
  west: number;
  south: number;
  east: number;
  north: number;
}

export interface BoxCoverOptions {
  /** Hard limit on the number of rectangles covering one region. */
  maxBoxes: number;
  /** Stop once region area / searched rectangle area reaches this ratio. */
  targetCoverage: number;
}

interface CoverCell {
  rectangle: Rectangle;
  fragment: Polygon | MultiPolygon;
  rectangleArea: number;
  fragmentArea: number;
  depth: number;
}

interface CellSplit {
  children: CoverCell[];
  savedArea: number;
  imbalance: number;
}

interface Candidate extends CellSplit {
  index: number;
  wastedArea: number;
}

type Axis = "longitude" | "latitude";

// Empty halves can be trimmed without spending another search, so a generous
// depth helps far-apart islands converge on their own boxes. It is still a
// finite guard against floating-point slivers that never quite disappear.
const MAX_SPLIT_DEPTH = 20;
const COVERAGE_EPSILON = 1e-9;

function featureOf(
  geometry: Polygon | MultiPolygon,
): Feature<Polygon | MultiPolygon> {
  return { type: "Feature", properties: {}, geometry };
}

function* positionsOf(geometry: Polygon | MultiPolygon): Iterable<Position> {
  const polygons =
    geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  for (const polygon of polygons) {
    for (const ring of polygon) {
      yield* ring;
    }
  }
}

export function boundsOf(geometry: Polygon | MultiPolygon): Rectangle {
  let south = Infinity;
  let north = -Infinity;
  let west = Infinity;
  let east = -Infinity;
  for (const [longitude, latitude] of positionsOf(geometry)) {
    south = Math.min(south, latitude);
    north = Math.max(north, latitude);
    west = Math.min(west, longitude);
    east = Math.max(east, longitude);
  }
  if (!Number.isFinite(south)) {
    throw new SpareroomError("the selected region has no coordinates");
  }
  // SpareRoom only lists the UK, so a near-world-wide naive box cannot be a
  // meaningful interpretation of an antimeridian-crossing geometry.
  if (east - west > 180) {
    throw new SpareroomError(
      "the selected region crosses the antimeridian, which SpareRoom's UK search cannot mean",
    );
  }
  return { west, south, east, north };
}

function polygonOf(rectangle: Rectangle): Feature<Polygon> {
  const { west, south, east, north } = rectangle;
  return {
    type: "Feature",
    properties: {},
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [west, south],
          [east, south],
          [east, north],
          [west, north],
          [west, south],
        ],
      ],
    },
  };
}

function cellFor(
  fragment: Polygon | MultiPolygon,
  clippingRectangle: Rectangle,
  depth: number,
): CoverCell | undefined {
  const clipped = intersect({
    type: "FeatureCollection",
    features: [featureOf(fragment), polygonOf(clippingRectangle)],
  } satisfies FeatureCollection<Polygon | MultiPolygon>);
  if (clipped === null) {
    return undefined;
  }

  // A split rectangle is only a clipping plane. Tighten each surviving
  // fragment in both dimensions immediately so every split sheds empty area.
  const rectangle = boundsOf(clipped.geometry);
  const fragmentArea = area(clipped);
  const rectangleArea = area(polygonOf(rectangle));
  if (!(fragmentArea > 0) || !(rectangleArea > 0)) {
    return undefined;
  }
  return {
    rectangle,
    fragment: clipped.geometry,
    rectangleArea,
    fragmentArea,
    depth,
  };
}

function bisect(rectangle: Rectangle, axis: Axis): [Rectangle, Rectangle] {
  if (axis === "longitude") {
    const middle = (rectangle.west + rectangle.east) / 2;
    return [
      { ...rectangle, east: middle },
      { ...rectangle, west: middle },
    ];
  }
  const middle = (rectangle.south + rectangle.north) / 2;
  return [
    { ...rectangle, north: middle },
    { ...rectangle, south: middle },
  ];
}

function splitCell(cell: CoverCell, axis: Axis): CellSplit | undefined {
  const children = bisect(cell.rectangle, axis).flatMap((rectangle) => {
    const child = cellFor(cell.fragment, rectangle, cell.depth + 1);
    return child === undefined ? [] : [child];
  });
  if (children.length === 0) {
    return undefined;
  }
  const childrenArea = children.reduce(
    (sum, child) => sum + child.rectangleArea,
    0,
  );
  return {
    children,
    savedArea: Math.max(0, cell.rectangleArea - childrenArea),
    // If both axes shed the same area now, favour the one that isolates a
    // sparse child most clearly; it tends to make the next split productive.
    imbalance:
      children.length === 1
        ? cell.fragmentArea
        : Math.abs(children[0].fragmentArea - children[1].fragmentArea),
  };
}

function preferredSplit(cell: CoverCell): CellSplit | undefined {
  const alternatives = [
    splitCell(cell, "longitude"),
    splitCell(cell, "latitude"),
  ].filter((split): split is CellSplit => split !== undefined);
  alternatives.sort(
    (a, b) => b.savedArea - a.savedArea || b.imbalance - a.imbalance,
  );
  return alternatives[0];
}

function coverageOf(cells: readonly CoverCell[]): number {
  const rectangleArea = cells.reduce(
    (sum, cell) => sum + cell.rectangleArea,
    0,
  );
  const fragmentArea = cells.reduce((sum, cell) => sum + cell.fragmentArea, 0);
  return fragmentArea / rectangleArea;
}

function bestPermittedSplit(
  cells: readonly CoverCell[],
  maxBoxes: number,
): Candidate | undefined {
  const candidates: Candidate[] = [];
  for (const [index, cell] of cells.entries()) {
    if (
      cell.depth >= MAX_SPLIT_DEPTH ||
      cell.fragmentArea / cell.rectangleArea >= 1 - COVERAGE_EPSILON
    ) {
      continue;
    }
    const split = preferredSplit(cell);
    if (
      split !== undefined &&
      cells.length - 1 + split.children.length <= maxBoxes
    ) {
      candidates.push({
        index,
        ...split,
        wastedArea: cell.rectangleArea - cell.fragmentArea,
      });
    }
  }
  candidates.sort(
    (a, b) =>
      b.savedArea - a.savedArea ||
      b.wastedArea - a.wastedArea ||
      b.imbalance - a.imbalance,
  );
  return candidates[0];
}

function polygonComponents(geometry: Polygon | MultiPolygon): Polygon[] {
  return geometry.type === "Polygon"
    ? [geometry]
    : geometry.coordinates.map((coordinates) => ({
        type: "Polygon",
        coordinates,
      }));
}

function initialCells(
  geometry: Polygon | MultiPolygon,
  maxBoxes: number,
): CoverCell[] {
  const components = polygonComponents(geometry);
  const initialFragments: (Polygon | MultiPolygon)[] =
    components.length <= maxBoxes ? components : [geometry];
  return initialFragments.flatMap((fragment) => {
    const cell = cellFor(fragment, boundsOf(fragment), 0);
    return cell === undefined ? [] : [cell];
  });
}

/**
 * Covers a region with a small adaptive set of rectangles.
 *
 * Disconnected components begin in separate rectangles when the budget permits.
 * The most productive remaining rectangle is then bisected and its fragments
 * tightened until the target coverage is met or the hard budget is exhausted.
 */
export function coverWithRectangles(
  geometry: Polygon | MultiPolygon,
  { maxBoxes, targetCoverage }: BoxCoverOptions,
): Rectangle[] {
  if (!Number.isInteger(maxBoxes) || maxBoxes < 1) {
    throw new RangeError("maxBoxes must be a positive integer");
  }
  if (!(targetCoverage > 0 && targetCoverage <= 1)) {
    throw new RangeError("targetCoverage must be above 0 and at most 1");
  }

  const cells = initialCells(geometry, maxBoxes);
  if (cells.length === 0) {
    throw new SpareroomError("the selected region has no area");
  }
  while (coverageOf(cells) + COVERAGE_EPSILON < targetCoverage) {
    const split = bestPermittedSplit(cells, maxBoxes);
    if (split === undefined) {
      break;
    }
    cells.splice(split.index, 1, ...split.children);
  }
  return cells
    .map(({ rectangle }) => rectangle)
    .sort((a, b) => a.west - b.west || a.south - b.south);
}
