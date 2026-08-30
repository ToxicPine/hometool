import { assertEquals, assertRejects } from "@std/assert";
import {
  createDrawnArea,
  deleteDrawnArea,
  listDrawnAreas,
  renameDrawnArea,
} from "../lib/drawn_area_api.ts";
import { RightmoveError } from "../lib/http.ts";
import { fixture, mockClient } from "./helpers.ts";

const cookie = "sso2=test-token";

Deno.test("listDrawnAreas returns validated areas", async () => {
  const client = mockClient((url, init) => {
    assertEquals(url.pathname, "/api/property-search/map/drawnAreas");
    assertEquals(new Headers(init?.headers).get("cookie"), cookie);
    return new Response(fixture("drawn_areas.json"));
  }, { cookie });
  const areas = await listDrawnAreas(client);
  assertEquals(areas.length, 3);
  assertEquals(areas[0].id, 10411272);
});

Deno.test("listDrawnAreas maps 401 to an expired-session error", async () => {
  const client = mockClient(() => new Response("", { status: 401 }), {
    cookie,
  });
  const error = await assertRejects(
    () => listDrawnAreas(client),
    RightmoveError,
    "RIGHTMOVE_SSO2 is invalid or has expired",
  );
  assertEquals(error.exitCode, 3);
});

Deno.test("drawn-area calls refuse to run without a cookie", async () => {
  const client = mockClient(() => new Response("{}"));
  const error = await assertRejects(
    () => listDrawnAreas(client),
    RightmoveError,
    "requires RIGHTMOVE_SSO2",
  );
  assertEquals(error.exitCode, 3);
});

Deno.test("createDrawnArea posts the recorded wire format", async () => {
  const client = mockClient((url, init) => {
    assertEquals(url.pathname, "/api/property-search/map/saveDrawnArea");
    assertEquals(init?.method, "POST");
    const headers = new Headers(init?.headers);
    assertEquals(headers.get("origin"), "https://rightmove.invalid");
    assertEquals(headers.get("content-type"), "application/json");
    assertEquals(
      init?.body,
      '{"polygons":["_fv}HoqP?_vJ~xFnzD_yFnzD"],"name":"my area"}',
    );
    return new Response('{"drawnAreaId":10411272}', { status: 201 });
  }, { cookie });
  const id = await createDrawnArea(client, "my area", [
    "_fv}HoqP?_vJ~xFnzD_yFnzD",
  ]);
  assertEquals(id, 10411272);
});

Deno.test("renameDrawnArea posts to updateDrawnArea/<id>", async () => {
  let requested: URL | undefined;
  const client = mockClient((url) => {
    requested = url;
    return new Response(null, { status: 204 });
  }, { cookie });
  await renameDrawnArea(client, 10411272, "renamed");
  assertEquals(
    requested?.pathname,
    "/api/property-search/map/updateDrawnArea/10411272",
  );
});

Deno.test("deleteDrawnArea posts to deleteDrawnArea/<id>", async () => {
  let requested: URL | undefined;
  const client = mockClient((url) => {
    requested = url;
    return new Response(null, { status: 204 });
  }, { cookie });
  await deleteDrawnArea(client, 10411272);
  assertEquals(
    requested?.pathname,
    "/api/property-search/map/deleteDrawnArea/10411272",
  );
});
