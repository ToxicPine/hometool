import { test } from "bun:test";
import { assertEquals, assertRejects } from "../../../tests/assert.ts";
import { noteDelete } from "../commands/note_delete.ts";
import { RightmoveError } from "../lib/http.ts";
import { setPropertyNote } from "../lib/note_api.ts";
import { fakeRightmove, mockClient, runCommand } from "./helpers.ts";

const cookie = "sso2=test-token";

test("setPropertyNote posts the recorded wire format", async () => {
  const client = mockClient(
    (url, init) => {
      assertEquals(url.pathname, "/properties/api/user/note");
      assertEquals(init?.method, "POST");
      const headers = new Headers(init?.headers);
      assertEquals(headers.get("origin"), "https://rightmove.invalid");
      assertEquals(headers.get("content-type"), "application/json");
      // the id goes over the wire as a string, as recorded
      assertEquals(
        init?.body,
        '{"propertyId":"91209810","note":"by the park"}',
      );
      return new Response('{"propertyNote":"by the park"}');
    },
    { cookie },
  );
  assertEquals(
    await setPropertyNote(client, 91209810, "by the park"),
    "by the park",
  );
});

test("removing a note stores an empty one", async () => {
  let body: string | undefined;
  const client = mockClient(
    (_url, init) => {
      body = String(init?.body);
      return new Response('{"propertyNote":""}');
    },
    { cookie },
  );
  assertEquals(await setPropertyNote(client, 91209810, ""), "");
  assertEquals(body, '{"propertyId":"91209810","note":""}');
});

test("setPropertyNote maps 401 to an expired-session error", async () => {
  const client = mockClient(() => new Response("", { status: 401 }), {
    cookie,
  });
  const error = await assertRejects(
    () => setPropertyNote(client, 91209810, "x"),
    RightmoveError,
    "invalid or has expired",
  );
  assertEquals(error.exitCode, 3);
});

test("setPropertyNote rejects an unexpected response shape", async () => {
  const client = mockClient(() => new Response('{"nope":1}'), { cookie });
  await assertRejects(
    () => setPropertyNote(client, 91209810, "x"),
    RightmoveError,
    "unexpected note shape",
  );
});

test("note-delete is silent after removing the note", async () => {
  const rightmove = fakeRightmove();
  try {
    rightmove.propertyNotes.set(91209810, "by the park");
    const run = await runCommand(noteDelete, rightmove, {}, ["91209810"]);
    assertEquals(run, { code: 0, stdout: "", stderr: "" });
    assertEquals(rightmove.propertyNotes.get(91209810), "");
  } finally {
    await rightmove.shutdown();
  }
});
