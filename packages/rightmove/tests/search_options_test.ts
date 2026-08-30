import { assertEquals, assertThrows } from "@std/assert";
import {
  channelFiltersSchema,
  toSearchFilters,
} from "../lib/search_options.ts";

function parse(input: Record<string, unknown>) {
  return channelFiltersSchema.safeParse({
    mustHave: [],
    dontShow: [],
    includeSSTC: false,
    includeLetAgreed: false,
    ...input,
  });
}

function message(input: Record<string, unknown>): string {
  const parsed = parse(input);
  if (parsed.success) {
    throw new Error("expected the filters to be rejected");
  }
  return parsed.error.issues[0]?.message ?? "";
}

Deno.test("each channel accepts its own features", () => {
  assertEquals(
    parse({ channel: "buy", mustHave: ["auction", "sharedOwnership"] }).success,
    true,
  );
  assertEquals(
    parse({ channel: "rent", mustHave: ["houseShare", "student"] }).success,
    true,
  );
  assertEquals(
    parse({ channel: "buy", dontShow: ["sharedOwnership"] }).success,
    true,
  );
  assertEquals(
    parse({ channel: "rent", dontShow: ["student", "houseShare"] }).success,
    true,
  );
  // shared by both
  assertEquals(parse({ channel: "buy", mustHave: ["garden"] }).success, true);
  assertEquals(parse({ channel: "rent", mustHave: ["garden"] }).success, true);
});

Deno.test("a wrong-channel feature is rejected, not silently matched", () => {
  // Rightmove answers these with zero results and no error
  assertEquals(
    message({ channel: "rent", mustHave: ["auction"] }),
    "option --must-have for --channel rent must be one of: garden, parking, newHome, retirement, houseShare, student",
  );
  assertEquals(
    message({ channel: "buy", mustHave: ["student"] }).includes(
      "--channel buy",
    ),
    true,
  );
  assertEquals(
    message({ channel: "buy", dontShow: ["houseShare"] }).includes(
      "--channel buy",
    ),
    true,
  );
  assertEquals(
    message({ channel: "rent", dontShow: ["sharedOwnership"] }).includes(
      "--channel rent",
    ),
    true,
  );
});

Deno.test("availability flags belong to one channel each", () => {
  assertEquals(parse({ channel: "buy", includeSSTC: true }).success, true);
  assertEquals(
    parse({ channel: "rent", includeLetAgreed: true }).success,
    true,
  );
  assertEquals(
    message({ channel: "rent", includeSSTC: true }),
    "option --include-sstc only applies to --channel buy",
  );
  assertEquals(
    message({ channel: "buy", includeLetAgreed: true }),
    "option --include-let-agreed only applies to --channel rent",
  );
});

Deno.test("only the channel's own availability flag reaches the wire", () => {
  const options = {
    channel: undefined,
    "min-price": undefined,
    "max-price": undefined,
    "min-bedrooms": undefined,
    "max-bedrooms": undefined,
    type: [],
    "days-since-added": undefined,
    "include-sstc": false,
    "include-let-agreed": false,
    "must-have": [],
    "dont-show": [],
    keywords: [],
  };
  const buy = parse({ channel: "buy", includeSSTC: true });
  const rent = parse({ channel: "rent", includeLetAgreed: true });
  if (!buy.success || !rent.success) {
    throw new Error("expected both channels to parse");
  }
  const buyFilters = toSearchFilters(options, buy.data);
  assertEquals(buyFilters.includeSSTC, true);
  assertEquals(buyFilters.includeLetAgreed, undefined);
  const rentFilters = toSearchFilters(options, rent.data);
  assertEquals(rentFilters.includeLetAgreed, true);
  assertEquals(rentFilters.includeSSTC, undefined);
});

Deno.test("an unknown channel has no branch at all", () => {
  assertEquals(parse({ channel: "commercial" }).success, false);
  assertThrows(() => {
    const parsed = parse({ channel: "buy", mustHave: ["nope"] });
    if (!parsed.success) throw new Error("rejected");
  });
});
