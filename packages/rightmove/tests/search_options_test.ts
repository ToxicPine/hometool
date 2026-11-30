import { test } from "bun:test";
import { assertEquals } from "../../../tests/assert.ts";
import {
  channelOptionsSchema,
  type FilterOptions,
  toSearchFilters,
} from "../lib/search_options.ts";

function parse(input: Record<string, unknown>) {
  return channelOptionsSchema.safeParse({
    mustHave: [],
    dontShow: [],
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

const noOptions: FilterOptions = {
  channel: undefined,
  "min-price": undefined,
  "max-price": undefined,
  "min-bedrooms": undefined,
  "max-bedrooms": undefined,
  type: [],
  "days-since-added": undefined,
  "include-sstc": undefined,
  "include-let-agreed": undefined,
  "must-have": [],
  "dont-show": [],
  keywords: [],
};

test("each channel accepts its own features", () => {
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

test("a wrong-channel feature is rejected, not silently matched", () => {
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

test("availability flags belong to one channel each", () => {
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

test("turning the other channel's flag off is still asking for it", () => {
  assertEquals(
    message({ channel: "rent", includeSSTC: false }),
    "option --include-sstc only applies to --channel buy",
  );
  assertEquals(
    message({ channel: "buy", includeLetAgreed: false }),
    "option --include-let-agreed only applies to --channel rent",
  );
  // ... whereas not mentioning it at all is how a rent search is spelled
  assertEquals(parse({ channel: "rent" }).success, true);
});

test("the channel and its own flag travel to the wire together", () => {
  const buy = parse({ channel: "buy", includeSSTC: true });
  const rent = parse({ channel: "rent" });
  if (!buy.success || !rent.success) {
    throw new Error("expected both channels to parse");
  }
  const buyFilters = toSearchFilters(noOptions, buy.data);
  assertEquals(buyFilters.channel, "BUY");
  assertEquals(Object.hasOwn(buyFilters, "includeLetAgreed"), false);
  assertEquals(
    buyFilters.channel === "BUY" ? buyFilters.includeSSTC : undefined,
    true,
  );
  const rentFilters = toSearchFilters(noOptions, rent.data);
  assertEquals(rentFilters.channel, "RENT");
  assertEquals(Object.hasOwn(rentFilters, "includeSSTC"), false);
  // an absent switch means no, once, here
  assertEquals(
    rentFilters.channel === "RENT" ? rentFilters.includeLetAgreed : undefined,
    false,
  );
});

test("an unknown channel has no branch at all", () => {
  assertEquals(parse({ channel: "commercial" }).success, false);
});
