import { z } from "zod";
import {
  CELL_DEGREES,
  cellId,
  cellRanges,
  toDegrees,
  toFixedCoord,
} from "./grid.ts";
import type { BoundingBox } from "./grid.ts";

// One file: a JSON header describing the sections, then the sections as packed
// typed arrays. Sorted by cell id, so a cell — and therefore a row of a
// bounding box — is a contiguous slice.

const MAGIC = "HOMETOOL/PLACES\n";
const VERSION = 1;

export interface PlaceRecord {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  categories: string[];
  address?: string;
  locality?: string;
  postcode?: string;
  country?: string;
  website?: string;
  tel?: string;
  closed?: string;
}

// Everything Foursquare gives us that is worth carrying. Strings are only
// decoded for the handful of places a query actually returns, so a field costs
// build time and disk but nothing per query — which is why the list is generous.
// Adding one here is the whole change.
export const TEXT_FIELDS = [
  "id",
  "name",
  "address",
  "locality",
  "postcode",
  "country",
  "website",
  "tel",
  "closed",
] as const satisfies readonly (keyof PlaceRecord)[];

export type TextField = typeof TEXT_FIELDS[number];

interface PackedText {
  offsets: Uint32Array;
  bytes: Uint8Array;
}

const byteCount = z.number().int().nonnegative();

// The header is read back off disk, so it is parsed rather than trusted: a
// truncated or hand-edited index fails here instead of somewhere downstream.
const headerSchema = z.object({
  version: z.number().int(),
  count: byteCount,
  cellDegrees: z.number().positive(),
  countries: z.array(z.string()),
  categories: z.array(z.string()),
  textFields: z.array(z.string()),
  builtAt: z.string(),
  sections: z.record(
    z.string(),
    z.object({ offset: byteCount, length: byteCount }),
  ),
});

export interface PlacesIndex {
  count: number;
  countries: string[];
  categories: string[];
  builtAt: string;
  cellIds: Uint32Array;
  cellStarts: Uint32Array;
  latitudes: Int32Array;
  longitudes: Int32Array;
  categoryOffsets: Uint32Array;
  categoryValues: Uint16Array;
  /** Packed strings, one entry per TEXT_FIELDS name, in that order. */
  text: PackedText[];
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function packStrings(values: readonly string[]): PackedText {
  const encoded = values.map((value) => encoder.encode(value));
  const offsets = new Uint32Array(values.length + 1);
  let total = 0;
  for (let i = 0; i < encoded.length; i++) {
    offsets[i] = total;
    total += encoded[i].length;
  }
  offsets[encoded.length] = total;
  const bytes = new Uint8Array(total);
  for (let i = 0; i < encoded.length; i++) {
    bytes.set(encoded[i], offsets[i]);
  }
  return { offsets, bytes };
}

export function buildIndex(
  records: readonly PlaceRecord[],
  countries: readonly string[],
  builtAt: string,
): PlacesIndex {
  // The cell id is computed once per record rather than twice per comparison,
  // which is the difference between seconds and tens of seconds at millions.
  const ordered = records
    .map((record) => ({
      record,
      cell: cellId(record.latitude, record.longitude),
    }))
    .sort((a, b) => a.cell - b.cell);
  const categoryIds = new Map<string, number>();
  const categoryValues: number[] = [];
  const categoryOffsets = new Uint32Array(ordered.length + 1);
  const latitudes = new Int32Array(ordered.length);
  const longitudes = new Int32Array(ordered.length);
  const cells: number[] = [];
  const starts: number[] = [];
  for (let i = 0; i < ordered.length; i++) {
    const { record, cell } = ordered[i];
    latitudes[i] = toFixedCoord(record.latitude);
    longitudes[i] = toFixedCoord(record.longitude);
    categoryOffsets[i] = categoryValues.length;
    for (const label of record.categories) {
      let id = categoryIds.get(label);
      if (id === undefined) {
        id = categoryIds.size;
        categoryIds.set(label, id);
      }
      categoryValues.push(id);
    }
    if (cells.length === 0 || cells[cells.length - 1] !== cell) {
      cells.push(cell);
      starts.push(i);
    }
  }
  categoryOffsets[ordered.length] = categoryValues.length;
  starts.push(ordered.length);
  const text = TEXT_FIELDS.map((field) =>
    packStrings(ordered.map(({ record }) => record[field] ?? ""))
  );
  return {
    count: ordered.length,
    countries: [...countries],
    categories: [...categoryIds.keys()],
    builtAt,
    cellIds: Uint32Array.from(cells),
    cellStarts: Uint32Array.from(starts),
    latitudes,
    longitudes,
    categoryOffsets,
    categoryValues: Uint16Array.from(categoryValues),
    text,
  };
}

function sectionViews(index: PlacesIndex): [string, ArrayBufferView][] {
  const views: [string, ArrayBufferView][] = [
    ["cellIds", index.cellIds],
    ["cellStarts", index.cellStarts],
    ["latitudes", index.latitudes],
    ["longitudes", index.longitudes],
    ["categoryOffsets", index.categoryOffsets],
    ["categoryValues", index.categoryValues],
  ];
  TEXT_FIELDS.forEach((field, i) => {
    views.push([`${field}.offsets`, index.text[i].offsets]);
    views.push([`${field}.bytes`, index.text[i].bytes]);
  });
  return views;
}

export function encodeIndex(index: PlacesIndex): Uint8Array {
  const views = sectionViews(index);
  const sections: Record<string, { offset: number; length: number }> = {};
  let offset = 0;
  const buffers = views.map(([name, view]) => {
    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    // every section is 4-byte aligned so the typed arrays can be mapped in place
    offset = Math.ceil(offset / 4) * 4;
    sections[name] = { offset, length: bytes.length };
    offset += bytes.length;
    return bytes;
  });
  const headerBytes = encoder.encode(
    JSON.stringify({
      version: VERSION,
      count: index.count,
      cellDegrees: CELL_DEGREES,
      countries: index.countries,
      categories: index.categories,
      textFields: [...TEXT_FIELDS],
      builtAt: index.builtAt,
      sections,
    }) + "\n",
  );
  const prefix = encoder.encode(MAGIC + String(headerBytes.length) + "\n");
  const sectionsStart = Math.ceil((prefix.length + headerBytes.length) / 4) * 4;
  const out = new Uint8Array(sectionsStart + offset);
  out.set(prefix, 0);
  out.set(headerBytes, prefix.length);
  for (let i = 0; i < views.length; i++) {
    out.set(buffers[i], sectionsStart + sections[views[i][0]].offset);
  }
  return out;
}

export function decodeIndex(bytes: Uint8Array): PlacesIndex {
  const preamble = decoder.decode(bytes.subarray(0, 64));
  if (!preamble.startsWith(MAGIC)) {
    throw new Error("not a foursquare index file");
  }
  const lengthEnd = preamble.indexOf("\n", MAGIC.length);
  const headerLength = Number(preamble.slice(MAGIC.length, lengthEnd));
  const headerStart = lengthEnd + 1;
  const header = headerSchema.parse(
    JSON.parse(
      decoder.decode(bytes.subarray(headerStart, headerStart + headerLength)),
    ),
  );
  if (header.version !== VERSION) {
    throw new Error(
      `foursquare index is version ${header.version}, this build reads ${VERSION} — rebuild it`,
    );
  }
  // The grid resolution decides which cell a coordinate lands in, so reading an
  // index built at another resolution would silently look in the wrong cells.
  if (header.cellDegrees !== CELL_DEGREES) {
    throw new Error(
      `foursquare index uses a ${header.cellDegrees}° grid, this build uses ${CELL_DEGREES}° — rebuild it`,
    );
  }
  // The typed arrays are mapped over the file's own bytes rather than copied,
  // which needs the backing buffer to be a plain ArrayBuffer.
  const { buffer } = bytes;
  if (!(buffer instanceof ArrayBuffer)) {
    throw new Error("a foursquare index must be read into an ArrayBuffer");
  }
  const sectionsStart = Math.ceil((headerStart + headerLength) / 4) * 4;
  const locateSection = (name: string): { start: number; length: number } => {
    const section = header.sections[name];
    if (section === undefined) {
      throw new Error(`foursquare index is missing its ${name} section`);
    }
    return {
      start: bytes.byteOffset + sectionsStart + section.offset,
      length: section.length,
    };
  };
  const readTypedSection = <T>(
    name: string,
    mapOver: (buffer: ArrayBuffer, start: number, length: number) => T,
    bytesPerEntry: number,
  ): T => {
    const { start, length } = locateSection(name);
    return mapOver(buffer, start, length / bytesPerEntry);
  };
  const text = TEXT_FIELDS.map((field) => {
    const offsets = readTypedSection(
      `${field}.offsets`,
      (b, o, l) => new Uint32Array(b, o, l),
      4,
    );
    const { start, length } = locateSection(`${field}.bytes`);
    return { offsets, bytes: new Uint8Array(buffer, start, length) };
  });
  return {
    count: header.count,
    countries: header.countries,
    categories: header.categories,
    builtAt: header.builtAt,
    cellIds: readTypedSection(
      "cellIds",
      (b, o, l) => new Uint32Array(b, o, l),
      4,
    ),
    cellStarts: readTypedSection(
      "cellStarts",
      (b, o, l) => new Uint32Array(b, o, l),
      4,
    ),
    latitudes: readTypedSection(
      "latitudes",
      (b, o, l) => new Int32Array(b, o, l),
      4,
    ),
    longitudes: readTypedSection(
      "longitudes",
      (b, o, l) => new Int32Array(b, o, l),
      4,
    ),
    categoryOffsets: readTypedSection(
      "categoryOffsets",
      (b, o, l) => new Uint32Array(b, o, l),
      4,
    ),
    categoryValues: readTypedSection(
      "categoryValues",
      (b, o, l) => new Uint16Array(b, o, l),
      2,
    ),
    text,
  };
}

function lowerBound(values: Uint32Array, target: number): number {
  let low = 0;
  let high = values.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (values[middle] < target) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

/** Indices of every point inside the box, found by cell range rather than scan. */
export function pointsInBox(
  index: PlacesIndex,
  box: BoundingBox,
): { start: number; end: number }[] {
  const spans: { start: number; end: number }[] = [];
  for (const range of cellRanges(box)) {
    const first = lowerBound(index.cellIds, range.first);
    const last = lowerBound(index.cellIds, range.last + 1);
    if (first < last) {
      spans.push({
        start: index.cellStarts[first],
        end: index.cellStarts[last],
      });
    }
  }
  return spans;
}

/** Whether a packed place has at least one category in the wanted set. */
export function hasAnyCategory(
  index: PlacesIndex,
  position: number,
  wantedCategoryIds: ReadonlySet<number>,
): boolean {
  for (
    let i = index.categoryOffsets[position];
    i < index.categoryOffsets[position + 1];
    i++
  ) {
    if (wantedCategoryIds.has(index.categoryValues[i])) {
      return true;
    }
  }
  return false;
}

// by position rather than name: index.text is parallel to TEXT_FIELDS
function readText(
  index: PlacesIndex,
  field: number,
  position: number,
): string | undefined {
  const { offsets, bytes } = index.text[field];
  const value = decoder.decode(
    bytes.subarray(offsets[position], offsets[position + 1]),
  );
  return value.length === 0 ? undefined : value;
}

export function readRecord(index: PlacesIndex, position: number): PlaceRecord {
  const categories: string[] = [];
  for (
    let i = index.categoryOffsets[position];
    i < index.categoryOffsets[position + 1];
    i++
  ) {
    categories.push(index.categories[index.categoryValues[i]]);
  }
  const record: PlaceRecord = {
    id: "",
    name: "",
    latitude: toDegrees(index.latitudes[position]),
    longitude: toDegrees(index.longitudes[position]),
    categories,
  };
  TEXT_FIELDS.forEach((field, i) => {
    const value = readText(index, i, position);
    if (value !== undefined) {
      record[field] = value;
    }
  });
  return record;
}
