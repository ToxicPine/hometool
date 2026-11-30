import type { Fetch } from "@hometool/misc/fetch";
import { readFileSync } from "node:fs";
import type { CommandDescriptor } from "@hometool/cli/command";
import type { SpareroomClient } from "../lib/http.ts";
import { envSchema } from "../lib/env.ts";

export function mockClient(
  handler: (url: URL, init?: RequestInit) => Response,
  options: { cookie?: string } = {},
): SpareroomClient {
  return {
    baseUrl: "https://spareroom.invalid",
    apiUrl: "https://api.spareroom.invalid",
    userAgent: "test",
    cookie: options.cookie ?? "session_key=test-key; session_id=test-id",
    signal: new AbortController().signal,
    fetchImpl: ((input: URL | Request | string, init?: RequestInit) =>
      Promise.resolve(handler(new URL(String(input)), init))) as Fetch,
  };
}

export function fixture(name: string): string {
  return readFileSync(new URL(`../fixtures/${name}`, import.meta.url), "utf8");
}

const searchResponse = JSON.parse(fixture("search_response.json"));

export interface FakeSavedSearch {
  search_id: string;
  search_name: string;
  search_type: string;
  where: string;
  daily_email_alerts_activated: string;
  instant_email_alerts_activated: string;
}

/**
 * The endpoints a command talks to, served locally: a command builds its
 * own client from the environment, so the way to run one end to end is to
 * point both origins somewhere that answers like SpareRoom.
 */
export interface FakeSpareroom {
  env: ReturnType<typeof envSchema.parse>;
  /** Which of the recorded listings the next search returns. */
  serveListings(ids: readonly string[]): void;
  savedSearches: FakeSavedSearch[];
  /** The sendemail form posts received, decoded. */
  sentMessages: Record<string, string>[];
  /** The myemailreply form posts received, decoded. */
  sentReplies: Record<string, string>[];
  searchesCreated: URL[];
  /** Stateless map searches received by the JSON API. */
  mapSearches: URL[];
  /** Server-side map-search copies created for saving. */
  copiedSearches: URL[];
  shutdown(): Promise<void>;
}

export function fakeSpareroom(): FakeSpareroom {
  let listingIds: readonly string[] = searchResponse.results.map(
    ({ advert_id }: { advert_id: string }) => advert_id,
  );
  let nextSearchId = 1485851642;
  const savedSearches: FakeSavedSearch[] = [];
  const sentMessages: Record<string, string>[] = [];
  const sentReplies: Record<string, string>[] = [];
  const searchesCreated: URL[] = [];
  const mapSearches: URL[] = [];
  const copiedSearches: URL[] = [];
  const copiedLocations = new Map<string, Record<string, unknown>>();
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async (request) => {
      const url = new URL(request.url);
      const { pathname, searchParams } = url;
      if (pathname === "/flatshare/search.pl") {
        searchesCreated.push(url);
        const target =
          searchParams.get("flatshare_type") === "offered"
            ? `/flatshare/?search_id=${nextSearchId}&`
            : `/flatmate/flatmates.pl?search_id=${nextSearchId}&`;
        nextSearchId++;
        return new Response(null, {
          status: 302,
          headers: { location: target },
        });
      }
      if (pathname === "/flatshare/search_copy_n_edit.pl") {
        copiedSearches.push(url);
        const searchId = String(nextSearchId++);
        copiedLocations.set(searchId, {
          latitude: searchParams.get("latitude"),
          longitude: searchParams.get("longitude"),
          latitude_delta: searchParams.get("latitude_delta"),
          longitude_delta: searchParams.get("longitude_delta"),
          gs_ids: [],
        });
        return new Response(null, {
          status: 302,
          headers: {
            location: `/flatshare/?search_id=${searchId}&sort_by=`,
          },
        });
      }
      if (pathname === "/flatshares" || pathname === "/flatmates") {
        if (searchParams.get("search_id") === null) {
          mapSearches.push(url);
        }
        const results = searchResponse.results.filter(
          ({ advert_id }: { advert_id: string }) =>
            listingIds.includes(advert_id),
        );
        return Response.json({
          ...searchResponse,
          count: results.length,
          results,
          ...(copiedLocations.has(searchParams.get("search_id") ?? "")
            ? {
                location_info: copiedLocations.get(
                  searchParams.get("search_id") ?? "",
                ),
              }
            : {}),
        });
      }
      if (pathname === "/flatshare/savesearch.pl") {
        const searchId = searchParams.get("search_id");
        // mutations answer with the updated listing, like the live site
        const listing = () =>
          Response.json({
            count: savedSearches.length,
            saved_searches: savedSearches,
          });
        if (searchParams.get("delete") === "1") {
          const index = savedSearches.findIndex(
            (saved) => saved.search_id === searchId,
          );
          if (index !== -1) {
            savedSearches.splice(index, 1);
          }
          return listing();
        }
        const name = searchParams.get("search_name");
        if (searchId !== null && name !== null) {
          savedSearches.push({
            search_id: searchId,
            search_name: name,
            search_type: searchParams.get("search_type") ?? "offered",
            where: "Hackney, London",
            daily_email_alerts_activated:
              searchParams.get("emailnotify") === "Y" ? "Y" : "N",
            instant_email_alerts_activated:
              searchParams.get("emailnotify_justin") === "Y" ? "Y" : "N",
          });
          return listing();
        }
        const searchType = searchParams.get("search_type");
        return Response.json({
          count: savedSearches.length,
          saved_searches: savedSearches.filter(
            (saved) => saved.search_type === searchType,
          ),
        });
      }
      if (pathname === "/flatshare/flatshare_detail.pl") {
        if (request.method === "POST") {
          const form: Record<string, string> = {};
          for (const [key, value] of new URLSearchParams(
            await request.text(),
          )) {
            form[key] = value;
          }
          sentMessages.push(form);
          return new Response(null, {
            status: 302,
            headers: {
              location: `/flatshare/mythreads.pl?thread_id=91000001`,
            },
          });
        }
        return new Response(fixture("detail_response.json"));
      }
      if (pathname === "/flatshare/mythreads_beta.pl") {
        if (searchParams.get("thread_id") !== null) {
          return new Response(fixture("thread_detail.json"));
        }
        return Response.json({
          success: 1,
          thread_count_total: sentMessages.length,
          threads: sentMessages.map((form, index) => ({
            thread_id: `16481449_${form.flatshare_id ?? index}`,
            direction: "out",
            snippet_long: form.message,
          })),
        });
      }
      if (
        pathname === "/flatshare/myemailreply.pl" &&
        request.method === "POST"
      ) {
        const form: Record<string, string> = {};
        for (const [key, value] of new URLSearchParams(await request.text())) {
          form[key] = value;
        }
        sentReplies.push(form);
        return new Response(null, {
          status: 302,
          headers: {
            location: `/flatshare/mythreads_beta.pl?thread_id=${form.thread_id}`,
          },
        });
      }
      return new Response("unexpected request", { status: 404 });
    },
  });
  const origin = `http://127.0.0.1:${server.port}`;
  return {
    env: envSchema.parse({
      SPAREROOM_SESSION_KEY: "test-key",
      SPAREROOM_SESSION_ID: "test-id",
      SPAREROOM_BASE_URL: origin,
      SPAREROOM_API_URL: origin,
    }),
    serveListings: (ids) => {
      listingIds = ids;
    },
    savedSearches,
    sentMessages,
    sentReplies,
    searchesCreated,
    mapSearches,
    copiedSearches,
    shutdown: async () => {
      await server.stop(true);
    },
  };
}

export interface CommandRun {
  code: number;
  stdout: string;
  stderr: string;
}

/** Runs a command the way the CLI runner would, on parsed arguments. */
export async function runCommand(
  command: CommandDescriptor,
  spareroom: FakeSpareroom,
  options: Record<string, (string | true)[]>,
  positionals: string[] = [],
): Promise<CommandRun> {
  const written = { stdout: "", stderr: "" };
  const sink = (stream: "stdout" | "stderr") =>
    new WritableStream<Uint8Array>({
      write(chunk) {
        written[stream] += new TextDecoder().decode(chunk);
      },
    }).getWriter();
  const stdout = sink("stdout");
  const stderr = sink("stderr");
  const code = await command.run({
    args: command.argsSchema.parse({ options, positionals }),
    env: command.envSchema.parse(spareroom.env),
    signal: new AbortController().signal,
    stdout,
    stderr,
  });
  return { code, ...written };
}
