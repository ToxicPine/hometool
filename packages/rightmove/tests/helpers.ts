import type { Fetch } from "@hometool/misc/fetch";
import { readFileSync } from "node:fs";
import type { CommandDescriptor } from "@hometool/cli/command";
import type { RightmoveClient } from "../lib/http.ts";
import { envSchema } from "../lib/env.ts";

export function mockClient(
  handler: (url: URL, init?: RequestInit) => Response,
  options: { cookie?: string } = {},
): RightmoveClient {
  return {
    baseUrl: "https://rightmove.invalid",
    typeaheadUrl: "https://los.invalid",
    userAgent: "test",
    cookie: options.cookie ?? "sso2=test-token",
    signal: new AbortController().signal,
    fetchImpl: ((input: URL | Request | string, init?: RequestInit) =>
      Promise.resolve(handler(new URL(String(input)), init))) as Fetch,
  };
}

export function fixture(name: string): string {
  return readFileSync(new URL(`../fixtures/${name}`, import.meta.url), "utf8");
}

const searchResponse = JSON.parse(fixture("search_response.json"));

export interface SavedArea {
  id: number;
  name: string;
  polygons: string[];
  updateTimestamp: number;
}

/**
 * The endpoints a command talks to, served locally: a command builds its own
 * client from the environment, so the way to run one end to end is to point
 * its base URL somewhere that answers like Rightmove.
 */
export interface FakeRightmove {
  env: ReturnType<typeof envSchema.parse>;
  /** Which of the recorded listings the next search returns. */
  serveListings(ids: readonly number[]): void;
  failSearches(): void;
  savedAreas: SavedArea[];
  propertyNotes: Map<number, string>;
  shutdown(): Promise<void>;
}

export function fakeRightmove(): FakeRightmove {
  let listingIds: readonly number[] = searchResponse.properties.map(
    ({ id }: { id: number }) => id,
  );
  let searchesFail = false;
  const savedAreas: SavedArea[] = [];
  const propertyNotes = new Map<number, string>();
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async (request) => {
      const { pathname } = new URL(request.url);
      if (pathname === "/api/property-search/listing/search") {
        if (searchesFail) {
          return new Response("nope", { status: 500 });
        }
        const properties = searchResponse.properties.filter(
          ({ id }: { id: number }) => listingIds.includes(id),
        );
        return Response.json({
          resultCount: String(properties.length),
          // one page, so the pagination walk stops without a "next"
          pagination: { total: 1, page: 1 },
          properties,
        });
      }
      if (pathname === "/api/property-search/map/drawnAreas") {
        return Response.json({ response: { drawnAreas: savedAreas } });
      }
      if (pathname === "/api/property-search/map/saveDrawnArea") {
        const { name, polygons } = await request.json();
        const area = {
          id: 10500000 + savedAreas.length + 1,
          name,
          polygons,
          updateTimestamp: 1788048200,
        };
        savedAreas.push(area);
        return Response.json({ drawnAreaId: area.id });
      }
      if (pathname === "/properties/api/user/note") {
        const { propertyId, note } = await request.json();
        propertyNotes.set(Number(propertyId), note);
        return Response.json({ propertyNote: note });
      }
      const write = pathname.match(
        /^\/api\/property-search\/map\/(updateDrawnArea|deleteDrawnArea)\/(\d+)$/,
      );
      if (write !== null) {
        const index = savedAreas.findIndex(({ id }) => id === Number(write[2]));
        if (index === -1) {
          return new Response("no such area", { status: 404 });
        }
        if (write[1] === "deleteDrawnArea") {
          savedAreas.splice(index, 1);
        } else {
          savedAreas[index].name = (await request.json()).name;
        }
        return new Response(null, { status: 204 });
      }
      return new Response("unexpected request", { status: 404 });
    },
  });
  return {
    env: envSchema.parse({
      RIGHTMOVE_SSO2: "test-token",
      RIGHTMOVE_BASE_URL: `http://127.0.0.1:${server.port}`,
    }),
    serveListings: (ids) => {
      listingIds = ids;
    },
    failSearches: () => {
      searchesFail = true;
    },
    savedAreas,
    propertyNotes,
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
  rightmove: FakeRightmove,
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
    env: command.envSchema.parse(rightmove.env),
    signal: new AbortController().signal,
    stdout,
    stderr,
  });
  return { code, ...written };
}
