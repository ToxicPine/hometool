import {
  asyncBufferFromFile,
  parquetMetadataAsync,
  parquetReadObjects,
} from "hyparquet";
import type { AsyncBuffer, FileMetaData, RowGroup } from "hyparquet";
import { compressors } from "hyparquet-compressors";
import { CliError, describeError } from "@hometool/cli/error";
import type { PlaceRecord } from "./index_format.ts";

// Only these columns are read. The dataset is columnar, so the ones we skip —
// including the fat WKB geometry — are never fetched off disk at all.
// Without these there is nothing to index, so their absence is fatal.
const REQUIRED_COLUMNS = [
  "fsq_place_id",
  "latitude",
  "longitude",
  "country",
] as const;

// Carried when the file has them. Foursquare can rename or drop a column
// between releases, and a subset extracted by someone else is a fair input, so
// a missing one leaves the field empty rather than failing a long build.
const OPTIONAL_COLUMNS = [
  "name",
  "fsq_category_labels",
  "date_closed",
  "address",
  "locality",
  "postcode",
  "website",
  "tel",
] as const;

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

// hyparquet hands DATE logical columns back as JS Date objects, while a
// subset re-exported through another tool may carry them as strings; a
// string-only read would silently treat every closed place as open.
function date(value: unknown): string | undefined {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime())
      ? undefined
      : value.toISOString().slice(0, 10);
  }
  return text(value);
}

function coordinate(value: unknown): number | undefined {
  const numeric = typeof value === "bigint" ? Number(value) : value;
  return typeof numeric === "number" && Number.isFinite(numeric)
    ? numeric
    : undefined;
}

function labels(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((label): label is string => typeof label === "string");
  }
  const single = text(value);
  return single === undefined ? [] : [single];
}

export interface IngestOptions {
  countries: ReadonlySet<string>;
  includeClosed: boolean;
  signal: AbortSignal;
}

// A release file holds millions of rows, so they are read a slice at a time:
// only the survivors of one slice are held while the next is decoded.
const CHUNK_ROWS = 200_000;

const countryDecoder = new TextDecoder("utf-8", { fatal: true });

function countryBound(value: unknown): string | undefined {
  let decoded: string;
  if (typeof value === "string") {
    decoded = value;
  } else if (value instanceof Uint8Array) {
    try {
      decoded = countryDecoder.decode(value);
    } catch {
      return undefined;
    }
  } else {
    return undefined;
  }
  // Rows are matched case-insensitively. Bounds in any other form cannot
  // safely prove that an upper-cased row is absent.
  return /^[A-Z]{2}$/.test(decoded) ? decoded : undefined;
}

/** False only when the country's statistics prove this group is disjoint. */
export function rowGroupMayMatchCountries(
  rowGroup: RowGroup,
  countries: ReadonlySet<string>,
): boolean {
  const statistics = rowGroup.columns.find((column) =>
    column.meta_data?.path_in_schema?.join(".") === "country"
  )?.meta_data?.statistics;
  if (
    statistics === undefined ||
    statistics.is_min_value_exact === false ||
    statistics.is_max_value_exact === false
  ) {
    return true;
  }
  const min = countryBound(statistics.min_value);
  const max = countryBound(statistics.max_value);
  if (min === undefined || max === undefined || min > max) {
    return true;
  }
  for (const country of countries) {
    if (min <= country && country <= max) {
      return true;
    }
  }
  return false;
}

interface RowRange {
  start: number;
  end: number;
}

function readableRanges(
  metadata: FileMetaData,
  options: IngestOptions,
): RowRange[] {
  const ranges: RowRange[] = [];
  let start = 0;
  for (const rowGroup of metadata.row_groups) {
    const end = start + Number(rowGroup.num_rows);
    if (rowGroupMayMatchCountries(rowGroup, options.countries)) {
      const previous = ranges.at(-1);
      if (previous !== undefined && previous.end === start) {
        previous.end = end;
      } else {
        ranges.push({ start, end });
      }
    }
    start = end;
  }
  return ranges;
}

/** Rows worth keeping from one parquet file. */
export async function readPlaces(
  path: string,
  options: IngestOptions,
): Promise<PlaceRecord[]> {
  let file: AsyncBuffer;
  let metadata: FileMetaData;
  try {
    file = await asyncBufferFromFile(path);
    metadata = await parquetMetadataAsync(file);
  } catch (error: unknown) {
    throw new CliError(
      `could not read ${path}: ${describeError(error)}`,
      { cause: error },
    );
  }
  const available = new Set(metadata.schema.map((element) => element.name));
  const missing = REQUIRED_COLUMNS.filter((name) => !available.has(name));
  if (missing.length > 0) {
    throw new CliError(
      `${path} is missing the column${missing.length === 1 ? "" : "s"} ${
        missing.join(", ")
      } — is it a Foursquare places file?`,
    );
  }
  const columns = [
    ...REQUIRED_COLUMNS,
    ...OPTIONAL_COLUMNS.filter((name) => available.has(name)),
  ];
  const kept: PlaceRecord[] = [];
  for (const range of readableRanges(metadata, options)) {
    for (let first = range.start; first < range.end; first += CHUNK_ROWS) {
      if (options.signal.aborted) {
        throw options.signal.reason;
      }
      const rows: Record<string, unknown>[] = await parquetReadObjects({
        file,
        metadata,
        compressors,
        columns,
        rowStart: first,
        rowEnd: Math.min(first + CHUNK_ROWS, range.end),
      });
      // pushed one at a time: spreading a chunk's worth of places as
      // arguments overflows the call stack
      for (const place of matchingPlaces(rows, options)) {
        kept.push(place);
      }
    }
  }
  return kept;
}

function* matchingPlaces(
  rows: readonly Record<string, unknown>[],
  options: IngestOptions,
): Generator<PlaceRecord> {
  for (const row of rows) {
    const country = text(row.country)?.toUpperCase();
    if (country === undefined || !options.countries.has(country)) {
      continue;
    }
    const closed = date(row.date_closed);
    if (closed !== undefined && !options.includeClosed) {
      continue;
    }
    const id = text(row.fsq_place_id);
    const latitude = coordinate(row.latitude);
    const longitude = coordinate(row.longitude);
    if (id === undefined || latitude === undefined || longitude === undefined) {
      continue;
    }
    yield {
      id,
      name: text(row.name) ?? "",
      latitude,
      longitude,
      categories: labels(row.fsq_category_labels),
      country,
      address: text(row.address),
      locality: text(row.locality),
      postcode: text(row.postcode),
      website: text(row.website),
      tel: text(row.tel),
      closed,
    };
  }
}
