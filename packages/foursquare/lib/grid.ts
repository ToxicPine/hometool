// Points are bucketed into a uniform lat/lon grid and the index is sorted by
// cell id, so every cell is one contiguous run. A bounding box then covers a
// contiguous span of cell ids per latitude row, which is what turns a query
// into a handful of range scans instead of a walk over the whole dataset.

export const CELL_DEGREES = 0.01;
export const LON_CELLS = Math.round(360 / CELL_DEGREES);
const LAT_CELLS = Math.round(180 / CELL_DEGREES);

// Coordinates are held as integers at 1e-7 degrees: ±90e7 fits in an int32 and
// the precision is far finer than the data's.
export const COORD_SCALE = 1e7;

export function toFixedCoord(degrees: number): number {
  return Math.round(degrees * COORD_SCALE);
}

export function toDegrees(fixed: number): number {
  return fixed / COORD_SCALE;
}

function clamp(value: number, limit: number): number {
  return value < 0 ? 0 : value >= limit ? limit - 1 : value;
}

export function latRow(latitude: number): number {
  return clamp(Math.floor((latitude + 90) / CELL_DEGREES), LAT_CELLS);
}

export function lonColumn(longitude: number): number {
  return clamp(Math.floor((longitude + 180) / CELL_DEGREES), LON_CELLS);
}

export function cellId(latitude: number, longitude: number): number {
  return latRow(latitude) * LON_CELLS + lonColumn(longitude);
}

export interface BoundingBox {
  minLatitude: number;
  minLongitude: number;
  maxLatitude: number;
  maxLongitude: number;
}

/** The inclusive cell-id span of each latitude row the box touches. */
export function cellRanges(
  box: BoundingBox,
): { first: number; last: number }[] {
  const firstColumn = lonColumn(box.minLongitude);
  const lastColumn = lonColumn(box.maxLongitude);
  const ranges: { first: number; last: number }[] = [];
  for (
    let row = latRow(box.minLatitude);
    row <= latRow(box.maxLatitude);
    row++
  ) {
    ranges.push({
      first: row * LON_CELLS + firstColumn,
      last: row * LON_CELLS + lastColumn,
    });
  }
  return ranges;
}
