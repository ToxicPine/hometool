import { assertEquals } from "@std/assert";
import { z } from "zod";
import { filterOptionSchemas, toSearchFilters } from "../lib/search_options.ts";

const schema = z.object(filterOptionSchemas);

function parse(options: Record<string, (string | true)[]>) {
  return toSearchFilters(schema.parse(options));
}

const allAccommodation = {
  showme_rooms: "Y",
  showme_1beds: "Y",
  showme_buddyup_properties: "Y",
};

Deno.test("offered searches include every accommodation kind by default", () => {
  const filters = parse({});
  assertEquals(filters.adType, "offered");
  assertEquals(filters.params, allAccommodation);
});

Deno.test("accommodation narrows the offered listing kinds", () => {
  assertEquals(
    parse({ accommodation: ["existing-shares,studios"] }).params,
    { showme_rooms: "Y", showme_1beds: "Y" },
  );
  assertEquals(parse({ type: ["wanted"] }).params, {});
});

Deno.test("a rent bound brings the period along, defaulting to pcm", () => {
  assertEquals(parse({ "max-rent": ["900"] }).params, {
    ...allAccommodation,
    max_rent: "900",
    per: "pcm",
  });
  assertEquals(parse({ "min-rent": ["150"], per: ["pw"] }).params, {
    ...allAccommodation,
    min_rent: "150",
    per: "pw",
  });
});

Deno.test("the period stays home without a rent bound", () => {
  assertEquals(parse({ per: ["pw"] }).params, allAccommodation);
});

Deno.test("available-from splits into the form's three fields", () => {
  assertEquals(parse({ "available-from": ["2026-10-01"] }).params, {
    ...allAccommodation,
    available_search: "Y",
    year_avail: "2026",
    mon_avail: "10",
    day_avail: "01",
  });
});

Deno.test("available-from rejects impossible calendar dates", () => {
  assertEquals(
    schema.safeParse({ "available-from": ["2026-02-30"] }).success,
    false,
  );
});

Deno.test("checkbox filters send Y when asked and nothing otherwise", () => {
  assertEquals(parse({ ensuite: [true], pets: ["true"] }).params, {
    ...allAccommodation,
    ensuite: "Y",
    pets_req: "Y",
  });
  assertEquals(parse({ ensuite: ["false"] }).params, allAccommodation);
});

Deno.test("furnished and smoking distinguish false from absent", () => {
  assertEquals(parse({ furnished: ["false"] }).params, {
    ...allAccommodation,
    furnished: "N",
  });
  assertEquals(parse({ smoking: [true] }).params, {
    ...allAccommodation,
    smoking: "Y",
  });
  assertEquals(parse({}).params, allAccommodation);
});

Deno.test("vocabulary filters translate to their wire spellings", () => {
  assertEquals(
    parse({
      "days-of-week": ["mon-fri"],
      "share-type": ["professional"],
      "bills-included": [true],
    }).params,
    {
      ...allAccommodation,
      days_of_wk_available: "Mon to Fri only",
      share_type: "P",
      bills_inc: "Yes",
    },
  );
});

Deno.test("scalar filters keep their values", () => {
  assertEquals(
    parse({
      type: ["wanted"],
      "min-age": ["21"],
      "max-age": ["35"],
      keyword: ["garden"],
      "gender-filter": ["mixed"],
    }),
    {
      adType: "wanted",
      params: {
        min_age_req: "21",
        max_age_req: "35",
        keyword: "garden",
        genderfilter: "mixed",
      },
    },
  );
});
