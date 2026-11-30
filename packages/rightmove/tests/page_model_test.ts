import { test } from "bun:test";
import { assertEquals, assertThrows } from "../../../tests/assert.ts";
import { stringify } from "devalue";
import { extractPageModel } from "../lib/page_model.ts";

function pageWithModel(model: { data: string; encoding?: string }): string {
  return `<html><head><script>
    window.__PAGE_MODEL = ${JSON.stringify(model)};
    window.adInfo = [{"key":"SO","value":["FALSE"]}];
  </script></head><body></body></html>`;
}

test("extractPageModel decodes the devalue encoding", () => {
  const value = {
    propertyData: { id: "92408700", bedrooms: 2, bathrooms: null },
    isAuthenticated: false,
  };
  const html = pageWithModel({ data: stringify(value), encoding: "on" });
  assertEquals(extractPageModel(html), value);
});

test("extractPageModel handles plain JSON payloads", () => {
  const value = { propertyData: { id: "1" } };
  const html = pageWithModel({ data: JSON.stringify(value) });
  assertEquals(extractPageModel(html), value);
});

test("extractPageModel ignores braces inside strings", () => {
  const value = { propertyData: { id: "1", note: 'has "}" inside' } };
  const html = pageWithModel({ data: stringify(value), encoding: "on" });
  assertEquals(extractPageModel(html), value);
});

test("extractPageModel rejects pages without a model", () => {
  assertThrows(
    () => extractPageModel("<html><body>404</body></html>"),
    Error,
    "__PAGE_MODEL",
  );
});
