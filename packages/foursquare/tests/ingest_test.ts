import { test } from "bun:test";
import { rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { assertEquals } from "../../../tests/assert.ts";
import type { RowGroup } from "hyparquet";
import { parquetWriteBuffer } from "hyparquet-writer";
import type { PlaceRecord } from "../lib/index_format.ts";
import { readPlaces, rowGroupMayMatchCountries } from "../lib/ingest.ts";

function groupWithCountryBounds(
  minValue?: unknown,
  maxValue?: unknown,
  exact: { min?: boolean; max?: boolean } = {},
): RowGroup {
  return {
    columns: [
      {
        file_offset: 0n,
        meta_data: {
          path_in_schema: ["country"],
          statistics: {
            min_value: minValue,
            max_value: maxValue,
            is_min_value_exact: exact.min,
            is_max_value_exact: exact.max,
          },
        },
      },
    ],
    num_rows: 1n,
    total_byte_size: 0n,
  } as RowGroup;
}

test("country bounds skip only provably disjoint row groups", () => {
  const gb = new Set(["GB"]);
  assertEquals(
    rowGroupMayMatchCountries(groupWithCountryBounds("GB", "GB"), gb),
    true,
  );
  assertEquals(
    rowGroupMayMatchCountries(groupWithCountryBounds("US", "US"), gb),
    false,
  );
  assertEquals(
    rowGroupMayMatchCountries(groupWithCountryBounds("FR", "US"), gb),
    true,
  );
  assertEquals(
    rowGroupMayMatchCountries(
      groupWithCountryBounds(
        new TextEncoder().encode("US"),
        new TextEncoder().encode("US"),
      ),
      gb,
    ),
    false,
  );
  // Missing, malformed, case-ambiguous, or explicitly inexact bounds all fall
  // back to reading the group.
  assertEquals(rowGroupMayMatchCountries(groupWithCountryBounds(), gb), true);
  assertEquals(
    rowGroupMayMatchCountries(groupWithCountryBounds("gb", "gb"), gb),
    true,
  );
  assertEquals(
    rowGroupMayMatchCountries(
      groupWithCountryBounds("US", "US", { min: false }),
      gb,
    ),
    true,
  );
  assertEquals(
    rowGroupMayMatchCountries(
      groupWithCountryBounds(new Uint8Array([0xff]), new Uint8Array([0xff])),
      gb,
    ),
    true,
  );
});

test("row-group pruning reads exactly the selected countries", async () => {
  const countries = ["US", "US", "GB", "GB", "FR", "FR"];
  const parquet = parquetWriteBuffer({
    codec: "UNCOMPRESSED",
    rowGroupSize: 2,
    columnData: [
      {
        name: "fsq_place_id",
        data: countries.map((_, i) => `place-${i}`),
        type: "STRING",
      },
      {
        name: "latitude",
        data: countries.map((_, i) => 50 + i / 10),
        type: "DOUBLE",
      },
      {
        name: "longitude",
        data: countries.map((_, i) => -1 - i / 10),
        type: "DOUBLE",
      },
      { name: "country", data: countries, type: "STRING" },
    ],
  });
  const path = await tempParquetPath();
  try {
    await writeFile(path, new Uint8Array(parquet));
    const records = await readPlaces(path, {
      countries: new Set(["GB"]),
      includeClosed: false,
      signal: new AbortController().signal,
    });
    const expected: PlaceRecord[] = [2, 3].map((i) => ({
      id: `place-${i}`,
      name: "",
      latitude: 50 + i / 10,
      longitude: -1 - i / 10,
      categories: [],
      country: "GB",
      address: undefined,
      locality: undefined,
      postcode: undefined,
      website: undefined,
      tel: undefined,
      closed: undefined,
    }));
    assertEquals(records, expected);
  } finally {
    await rm(path);
  }
});

// The release files type date_closed as a parquet DATE column, which
// hyparquet hands back as JS Date objects — a string-only read would treat
// every closed place as open.
test("date_closed filters closed places when typed as a DATE column", async () => {
  // The writer's typed API has no DATE shorthand, so spell the schema out;
  // hyparquet reads INT32/DATE columns back as JS Date objects.
  const parquet = parquetWriteBuffer({
    codec: "UNCOMPRESSED",
    schema: [
      { name: "root", num_children: 5 },
      {
        name: "fsq_place_id",
        type: "BYTE_ARRAY",
        converted_type: "UTF8",
        repetition_type: "REQUIRED",
      },
      { name: "latitude", type: "DOUBLE", repetition_type: "REQUIRED" },
      { name: "longitude", type: "DOUBLE", repetition_type: "REQUIRED" },
      {
        name: "country",
        type: "BYTE_ARRAY",
        converted_type: "UTF8",
        repetition_type: "REQUIRED",
      },
      {
        name: "date_closed",
        type: "INT32",
        converted_type: "DATE",
        repetition_type: "OPTIONAL",
      },
    ],
    columnData: [
      { name: "fsq_place_id", data: ["open", "closed"] },
      { name: "latitude", data: [50.1, 50.2] },
      { name: "longitude", data: [-1.1, -1.2] },
      { name: "country", data: ["GB", "GB"] },
      { name: "date_closed", data: [null, new Date("2019-05-01T00:00:00Z")] },
    ],
  });
  const path = await tempParquetPath();
  try {
    await writeFile(path, new Uint8Array(parquet));
    const open = await readPlaces(path, {
      countries: new Set(["GB"]),
      includeClosed: false,
      signal: new AbortController().signal,
    });
    assertEquals(
      open.map((record) => record.id),
      ["open"],
    );
    const all = await readPlaces(path, {
      countries: new Set(["GB"]),
      includeClosed: true,
      signal: new AbortController().signal,
    });
    assertEquals(
      all.map((record) => record.closed),
      [undefined, "2019-05-01"],
    );
  } finally {
    await rm(path);
  }
});

async function tempParquetPath(): Promise<string> {
  return `${tmpdir()}/hometool-${crypto.randomUUID()}.parquet`;
}
