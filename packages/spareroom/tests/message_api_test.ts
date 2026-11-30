import { test } from "bun:test";
import { assertEquals, assertRejects } from "../../../tests/assert.ts";
import {
  fetchThread,
  listThreads,
  replyToThread,
  sendMessage,
} from "../lib/message_api.ts";
import { SpareroomError } from "../lib/http.ts";
import { fixture, mockClient } from "./helpers.ts";

test("sendMessage posts the contact form", async () => {
  let posted:
    { url: URL; body: string; headers: Record<string, string> } | undefined;
  const client = mockClient((url, init) => {
    posted = {
      url,
      body: String(init?.body),
      headers: init?.headers as Record<string, string>,
    };
    return new Response(null, {
      status: 302,
      headers: { location: "/flatshare/flatshare_detail.pl?sent=1" },
    });
  });
  await sendMessage(
    client,
    "18170073",
    "offered",
    "Hi, is the room still available?",
  );
  assertEquals(posted?.url.pathname, "/flatshare/flatshare_detail.pl");
  const form = new URLSearchParams(posted?.body);
  assertEquals(form.get("flatshare_id"), "18170073");
  assertEquals(form.get("flatshare_type"), "offered");
  assertEquals(form.get("action"), "sendemail");
  assertEquals(form.get("mode"), "contact");
  assertEquals(form.get("submode"), "byemail");
  assertEquals(form.get("message"), "Hi, is the room still available?");
  // the site's forms only post same-site
  assertEquals(posted?.headers.origin, "https://spareroom.invalid");
});

test("a re-rendered contact form is a refused send", async () => {
  const client = mockClient(() => new Response("<html>form</html>"));
  await assertRejects(
    () => sendMessage(client, "1", "offered", "hello"),
    SpareroomError,
    "did not accept the message",
  );
});

test("listThreads reads the chosen folder of the beta inbox", async () => {
  const folders: (string | null)[] = [];
  const client = mockClient((url) => {
    assertEquals(url.pathname, "/flatshare/mythreads_beta.pl");
    folders.push(url.searchParams.get("folder"));
    return Response.json({
      success: 1,
      thread_count_total: 1,
      threads: [{ thread_id: "16481449_18406741", direction: "out" }],
    });
  });
  const sent = await listThreads(client, "sent");
  assertEquals(sent[0].thread_id, "16481449_18406741");
  await listThreads(client, "inbox");
  // inbox is the endpoint's default, spelled by omission
  assertEquals(folders, ["sent", null]);
});

test("an empty folder parses as no threads", async () => {
  const client = mockClient(() =>
    Response.json({
      success: 1,
      thread_count_total: 0,
      response_type: "warning",
      response: "No conversations found",
    }),
  );
  assertEquals(await listThreads(client, "inbox"), []);
});

test("fetchThread parses the conversation", async () => {
  const client = mockClient((url) => {
    assertEquals(url.searchParams.get("thread_id"), "16481449_18406741");
    return new Response(fixture("thread_detail.json"));
  });
  const thread = await fetchThread(client, "16481449_18406741");
  assertEquals(thread.conversation.length, 1);
  assertEquals(thread.conversation[0].direction, "out");
  assertEquals(thread.conversation[0].date_sent_iso, "2026-08-31T02:14:37Z");
  assertEquals(
    thread.conversation[0].message_plaintext,
    "Hi, is the room still available?",
  );
});

test("replyToThread anchors the reply to the newest message", async () => {
  let replied: string | undefined;
  const client = mockClient((url, init) => {
    if (url.pathname === "/flatshare/mythreads_beta.pl") {
      return new Response(fixture("thread_detail.json"));
    }
    assertEquals(url.pathname, "/flatshare/myemailreply.pl");
    replied = String(init?.body);
    return new Response(null, {
      status: 302,
      headers: { location: "/flatshare/mythreads_beta.pl?thread_id=x" },
    });
  });
  await replyToThread(client, "16481449_18406741", "Thanks — when can I view?");
  const form = new URLSearchParams(replied);
  assertEquals(form.get("formaction"), "reply");
  assertEquals(form.get("thread_id"), "16481449_18406741");
  assertEquals(form.get("message_id"), "986527509");
  assertEquals(form.get("listing_id"), "18406741");
  // our own id, read off the outgoing message
  assertEquals(form.get("user_id"), "24707073");
  assertEquals(form.get("message"), "Thanks — when can I view?");
});

test("replyToThread refuses a thread with no messages", async () => {
  const client = mockClient(() =>
    Response.json({ success: 1, conversation: [] }),
  );
  await assertRejects(
    () => replyToThread(client, "1_2", "hello"),
    SpareroomError,
    "no messages",
  );
});
