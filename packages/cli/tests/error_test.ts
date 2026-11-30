import { test } from "bun:test";
import { assertEquals } from "../../../tests/assert.ts";
import { retryMetadata } from "../error.ts";

const NOW = Date.parse("2026-09-01T00:00:00.000Z");

test("a rate limit without a schedule is still marked retryable", () => {
  assertEquals(retryMetadata({ status: 429, headers: new Headers() }, NOW), {
    retryAfter: null,
  });
});

test("Retry-After delta-seconds normalize to an absolute time", () => {
  assertEquals(
    retryMetadata(
      {
        status: 429,
        headers: new Headers({ "retry-after": "90" }),
      },
      NOW,
    ),
    {
      retryAfter: "2026-09-01T00:01:30.000Z",
    },
  );
});

test("Retry-After HTTP dates are normalized", () => {
  assertEquals(
    retryMetadata(
      {
        status: 503,
        headers: new Headers({
          "retry-after": "Tue, 01 Sep 2026 00:02:00 GMT",
        }),
      },
      NOW,
    ),
    {
      retryAfter: "2026-09-01T00:02:00.000Z",
    },
  );
});

test("ordinary HTTP failures do not claim retryability", () => {
  assertEquals(retryMetadata({ status: 404, headers: new Headers() }, NOW), {});
});

test("gateway failures are not assumed safe to retry", () => {
  assertEquals(retryMetadata({ status: 503, headers: new Headers() }, NOW), {});
});
