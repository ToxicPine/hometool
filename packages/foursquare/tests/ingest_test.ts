import { assertEquals } from "@std/assert";
import type { RowGroup } from "hyparquet";
import { parquetWriteBuffer } from "hyparquet-writer";
import {
  buildIndex,
  encodeIndex,
  type PlaceRecord,
} from "../lib/index_format.ts";
import { readPlaces, rowGroupMayMatchCountries } from "../lib/ingest.ts";

function groupWithCountryBounds(
  minValue?: unknown,
  maxValue?: unknown,
  exact: { min?: boolean; max?: boolean } = {},
): RowGroup {
  return {
    columns: [{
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
    }],
    num_rows: 1n,
    total_byte_size: 0n,
  } as RowGroup;
}

Deno.test("country bounds skip only provably disjoint row groups", () => {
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

Deno.test("row-group pruning produces the exact canonical index", async () => {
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
  const path = await Deno.makeTempFile({ suffix: ".parquet" });
  try {
    await Deno.writeFile(path, new Uint8Array(parquet));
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
    const builtAt = "2026-08-30T00:00:00.000Z";
    assertEquals(
      encodeIndex(buildIndex(records, ["GB"], builtAt)),
      encodeIndex(buildIndex(expected, ["GB"], builtAt)),
    );
  } finally {
    await Deno.remove(path);
  }
});
