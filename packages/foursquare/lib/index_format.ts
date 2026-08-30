import { z } from "zod";
import { CliError, describeError, renderIssues } from "@hometool/cli/error";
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
const MAX_CATEGORY_ID = 0xffff;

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

const nonNegativeInt = z.number().int().nonnegative();

// The header is read back off disk, so it is parsed rather than trusted: a
// truncated or hand-edited index fails here instead of somewhere downstream.
const headerSchema = z.object({
  version: z.number().int(),
  count: nonNegativeInt,
  cellDegrees: z.number().positive(),
  countries: z.array(z.string()),
  categories: z.array(z.string()),
  textFields: z.array(z.string()),
  builtAt: z.string(),
  sections: z.record(
    z.string(),
    z.object({ offset: nonNegativeInt, length: nonNegativeInt }),
  ),
});

export interface PlacesIndex {
  count: number;
  countries: string[];
  /** Every distinct label, one entry per category id, in that order. */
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
        // Category ids are packed as Uint16Array, so a bigger vocabulary
        // would wrap and quietly file places under the wrong labels.
        if (categoryIds.size > MAX_CATEGORY_ID) {
          throw new CliError(
            `more than ${
              MAX_CATEGORY_ID + 1
            } distinct category labels — is the category column what it should be?`,
          );
        }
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

// The preamble is the magic followed by the header's byte length, so the
// header is found without trusting anything the header itself says. Every way
// this can go wrong is a corrupt file, and says so.
function readHeader(
  bytes: Uint8Array,
): { header: z.output<typeof headerSchema>; sectionsStart: number } {
  const preamble = decoder.decode(bytes.subarray(0, 64));
  if (!preamble.startsWith(MAGIC)) {
    throw new CliError("not a foursquare index file");
  }
  const lengthEnd = preamble.indexOf("\n", MAGIC.length);
  const headerLength = lengthEnd === -1
    ? NaN
    : Number(preamble.slice(MAGIC.length, lengthEnd));
  if (!Number.isInteger(headerLength) || headerLength <= 0) {
    throw new CliError("foursquare index has no readable header length");
  }
  const headerStart = lengthEnd + 1;
  if (headerStart + headerLength > bytes.length) {
    throw new CliError("foursquare index is truncated: its header is cut off");
  }
  let document: unknown;
  try {
    document = JSON.parse(
      decoder.decode(bytes.subarray(headerStart, headerStart + headerLength)),
    );
  } catch (error: unknown) {
    throw new CliError(
      `foursquare index header is not valid JSON: ${describeError(error)}`,
      { cause: error },
    );
  }
  const header = headerSchema.safeParse(document);
  if (!header.success) {
    throw new CliError(
      `foursquare index header is malformed:\n${renderIssues(header.error)}`,
    );
  }
  return {
    header: header.data,
    sectionsStart: Math.ceil((headerStart + headerLength) / 4) * 4,
  };
}

interface TypedArrayConstructor<T> {
  new (buffer: ArrayBuffer, byteOffset: number, length: number): T;
  readonly BYTES_PER_ELEMENT: number;
}

export function decodeIndex(bytes: Uint8Array): PlacesIndex {
  const { header, sectionsStart } = readHeader(bytes);
  if (header.version !== VERSION) {
    throw new CliError(
      `foursquare index is version ${header.version}, this build reads ${VERSION}`,
    );
  }
  // The grid resolution decides which cell a coordinate lands in, so reading an
  // index built at another resolution would silently look in the wrong cells.
  if (header.cellDegrees !== CELL_DEGREES) {
    throw new CliError(
      `foursquare index uses a ${header.cellDegrees}° grid, this build uses ${CELL_DEGREES}°`,
    );
  }
  // The text sections are named after the fields they hold, so a different
  // list is a different layout — which would otherwise surface much later as
  // a section this build thinks is missing.
  if (header.textFields.join(",") !== TEXT_FIELDS.join(",")) {
    throw new CliError(
      `foursquare index carries the fields ${
        header.textFields.join(", ")
      }, this build reads ${TEXT_FIELDS.join(", ")}`,
    );
  }
  // The typed arrays are mapped over the file's own bytes rather than copied,
  // which needs the backing buffer to be a plain ArrayBuffer.
  const { buffer } = bytes;
  if (!(buffer instanceof ArrayBuffer)) {
    throw new CliError("a foursquare index must be read into an ArrayBuffer");
  }
  const readSection = <T>(
    name: string,
    ArrayType: TypedArrayConstructor<T>,
  ): T => {
    const section = header.sections[name];
    if (section === undefined) {
      throw new CliError(`foursquare index is missing its ${name} section`);
    }
    const start = bytes.byteOffset + sectionsStart + section.offset;
    // Checked rather than caught: mapping a typed array over an unaligned,
    // part-entry or out-of-range span is a RangeError from the runtime.
    if (
      start % ArrayType.BYTES_PER_ELEMENT !== 0 ||
      section.length % ArrayType.BYTES_PER_ELEMENT !== 0 ||
      start + section.length > bytes.byteOffset + bytes.byteLength
    ) {
      throw new CliError(
        `foursquare index has an unusable ${name} section (offset ${section.offset}, ${section.length} bytes)`,
      );
    }
    return new ArrayType(
      buffer,
      start,
      section.length / ArrayType.BYTES_PER_ELEMENT,
    );
  };
  return {
    count: header.count,
    countries: header.countries,
    categories: header.categories,
    builtAt: header.builtAt,
    cellIds: readSection("cellIds", Uint32Array),
    cellStarts: readSection("cellStarts", Uint32Array),
    latitudes: readSection("latitudes", Int32Array),
    longitudes: readSection("longitudes", Int32Array),
    categoryOffsets: readSection("categoryOffsets", Uint32Array),
    categoryValues: readSection("categoryValues", Uint16Array),
    text: TEXT_FIELDS.map((field) => ({
      offsets: readSection(`${field}.offsets`, Uint32Array),
      bytes: readSection(`${field}.bytes`, Uint8Array),
    })),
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
  const text: Partial<Record<TextField, string>> = {};
  TEXT_FIELDS.forEach((field, i) => {
    const value = readText(index, i, position);
    if (value !== undefined) {
      text[field] = value;
    }
  });
  // id and name are stored like every other text field, and an empty one is
  // stored as no text at all; the record carries them as the empty string.
  const { id = "", name = "", ...rest } = text;
  return {
    id,
    name,
    latitude: toDegrees(index.latitudes[position]),
    longitude: toDegrees(index.longitudes[position]),
    categories,
    ...rest,
  };
}
