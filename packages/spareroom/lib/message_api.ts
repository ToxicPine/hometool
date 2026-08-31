import {
  EXIT_AUTH,
  expectOk,
  parseJsonResponse,
  request,
  type SpareroomClient,
  SpareroomError,
} from "./http.ts";
import {
  type AdType,
  type ThreadDetail,
  threadDetailResponseSchema,
  type ThreadMessage,
  threadsResponseSchema,
  type ThreadSummary,
} from "./schemas.ts";

// Sending is the same form post the ad page's message box makes. SpareRoom
// answers it with a redirect; the thread the send created is only visible
// afterwards, as the ad's thread_id and in the Sent folder of the inbox.
export async function sendMessage(
  client: SpareroomClient,
  advertId: string,
  adType: AdType,
  message: string,
): Promise<void> {
  const url = new URL("/flatshare/flatshare_detail.pl", client.baseUrl);
  const response = await request(client, url, {
    method: "POST",
    form: {
      flatshare_id: advertId,
      flatshare_type: adType,
      mode: "contact",
      submode: "byemail",
      action: "sendemail",
      message,
    },
  });
  await expectAccepted(
    response,
    "SpareRoom did not accept the message; the ad may no longer be contactable, or your account may need to confirm details on the website first",
  );
}

// A message form answers acceptance with a redirect; anything else is the
// form re-rendered, an HTML page whose only readable signal is its status.
// A redirect is only acceptance if it does not point at the login page —
// form endpoints send a signed-out caller there instead of answering with
// the JSON error the GET endpoints use.
async function expectAccepted(
  response: Response,
  message: string,
): Promise<void> {
  await response.body?.cancel();
  if (response.status < 300 || response.status >= 400) {
    throw new SpareroomError(`${message} (status ${response.status})`);
  }
  const location = response.headers.get("location") ?? "";
  if (
    /log[oi]n/i.test(new URL(location, "https://spareroom.invalid").pathname)
  ) {
    throw new SpareroomError(
      "SpareRoom rejected the session: SPAREROOM_SESSION_KEY/SPAREROOM_SESSION_ID are invalid or have expired (sign in again and copy fresh cookies)",
      { exitCode: EXIT_AUTH },
    );
  }
}

export const threadFolders = [
  "inbox",
  "sent",
  "unread",
  "unreplied",
  "deleted",
] as const;
export type ThreadFolder = (typeof threadFolders)[number];

/**
 * One folder of the inbox. A first contact nobody has answered lives in
 * "sent" only; "inbox" holds conversations with incoming messages.
 */
export async function listThreads(
  client: SpareroomClient,
  folder: ThreadFolder,
): Promise<ThreadSummary[]> {
  const url = new URL("/flatshare/mythreads_beta.pl", client.baseUrl);
  url.searchParams.set("format", "json");
  if (folder !== "inbox") {
    url.searchParams.set("folder", folder);
  }
  const response = await request(client, url);
  await expectOk(response, "message threads");
  const parsed = await parseJsonResponse(
    response,
    threadsResponseSchema,
    "message threads",
  );
  return parsed.threads;
}

export async function fetchThread(
  client: SpareroomClient,
  threadId: string,
): Promise<ThreadDetail> {
  const url = new URL("/flatshare/mythreads_beta.pl", client.baseUrl);
  url.searchParams.set("format", "json");
  url.searchParams.set("thread_id", threadId);
  const response = await request(client, url);
  await expectOk(response, "message thread");
  return await parseJsonResponse(
    response,
    threadDetailResponseSchema,
    "message thread",
  );
}

/** Which user id is ours in a message, whichever way it travelled. A
 * message that does not say which way that was gets no answer — guessing
 * would risk posting the counterparty's id as our own. */
function ownUserId(message: ThreadMessage): string | undefined {
  switch (message.direction) {
    case "out":
      return message.user_id_from;
    case "in":
      return message.user_id_to;
    default:
      return undefined;
  }
}

/**
 * Replies into an existing conversation — the same post the thread page's
 * reply box makes. The reply form is anchored to the newest message, so
 * the thread is read first and the reply carries that message's id.
 */
export async function replyToThread(
  client: SpareroomClient,
  threadId: string,
  message: string,
): Promise<void> {
  const thread = await fetchThread(client, threadId);
  // The conversation arrives oldest-first, but the payload flags the newest
  // message explicitly, and the flag is what the site's own reply form is
  // anchored to — position is only the fallback.
  const newest = thread.conversation.find(
    (candidate) => Number(candidate.last_message_in_thread) === 1,
  ) ?? thread.conversation.at(-1);
  if (newest === undefined) {
    throw new SpareroomError(
      `thread ${threadId} has no messages to reply to`,
    );
  }
  const userId = ownUserId(newest);
  if (
    newest.message_id === undefined || newest.advert_id === undefined ||
    userId === undefined
  ) {
    throw new SpareroomError(
      `SpareRoom returned thread ${threadId} without the fields a reply needs`,
    );
  }
  const url = new URL("/flatshare/myemailreply.pl", client.baseUrl);
  const response = await request(client, url, {
    method: "POST",
    form: {
      formaction: "reply",
      thread_id: threadId,
      message_id: newest.message_id,
      listing_id: newest.advert_id,
      user_id: userId,
      message,
      redirect_back_to_thread: "1",
    },
  });
  await expectAccepted(response, "SpareRoom did not accept the reply");
}
