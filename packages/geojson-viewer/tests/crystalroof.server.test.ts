import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  configuredCrystalRoofDatasets,
  createCrystalRoofTileResponse,
} from "../src/server/crystalroof.server.ts";

const ENV_KEYS = [
  "CRYSTALROOF_CLIENT_API_URL",
  "CRYSTALROOF_CLIENT_SITE_URL",
  "CRYSTALROOF_CLIENT_USER_AGENT",
  "CRYSTALROOF_CLIENT_AWS_WAF_TOKEN",
] as const;

const originalEnv = new Map(
  ENV_KEYS.map((key) => [key, Deno.env.get(key)] as const),
);
let originNumber = 0;

function configure(): string {
  const origin = `https://crystalroof-viewer-test-${originNumber++}.invalid`;
  Deno.env.set("CRYSTALROOF_CLIENT_API_URL", `${origin}/data-api`);
  Deno.env.set("CRYSTALROOF_CLIENT_SITE_URL", origin);
  Deno.env.set("CRYSTALROOF_CLIENT_USER_AGENT", "viewer-test-agent");
  Deno.env.set("CRYSTALROOF_CLIENT_AWS_WAF_TOKEN", "viewer-test-token");
  return origin;
}

function imageResponse(contentType = "image/png"): Response {
  return new Response(new Uint8Array([1, 2, 3]), {
    headers: { "content-type": contentType },
  });
}

describe.sequential("CrystalRoof tile proxy", () => {
  beforeEach(() => {
    configure();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    for (const [key, value] of originalEnv) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  });

  it("enables the catalogue only when every explicit session value exists", () => {
    expect(configuredCrystalRoofDatasets()).toHaveLength(13);
    Deno.env.delete("CRYSTALROOF_CLIENT_USER_AGENT");
    expect(configuredCrystalRoofDatasets()).toBeUndefined();
  });

  it("rejects unknown layers and invalid coordinates without fetching", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    expect(
      (await createCrystalRoofTileResponse("not-a-layer", "1", "0", "0"))
        .status,
    )
      .toBe(404);
    expect(
      (await createCrystalRoofTileResponse("base-grey", "1", "2", "0")).status,
    )
      .toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forwards only the configured browser session to an allowlisted tile", async () => {
    const fetchMock = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) =>
      Promise.resolve(imageResponse("image/jpeg"))
    );
    vi.stubGlobal("fetch", fetchMock);

    const response = await createCrystalRoofTileResponse(
      "base-grey",
      "1",
      "0",
      "1",
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(response.headers.get("cache-control")).toBe("private, max-age=3600");
    const [input, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(input)).toMatch(
      /\/layers\/osm_uk_grey\/v4\/1\/0\/1\.jpeg$/,
    );
    const headers = new Headers(init?.headers);
    expect(headers.get("cookie")).toBe("aws-waf-token=viewer-test-token");
    expect(headers.get("user-agent")).toBe("viewer-test-agent");
  });

  it("rejects a successful upstream response that is not an image", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          new Response("not a tile", {
            headers: { "content-type": "text/html" },
          }),
        )
      ),
    );

    const response = await createCrystalRoofTileResponse(
      "base-grey",
      "1",
      "0",
      "0",
    );
    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({
      error: "CrystalRoof returned a non-image tile",
    });
  });

  it("shares one in-flight Crime month lookup across concurrent tile requests", async () => {
    let releaseReport!: () => void;
    const reportGate = new Promise<void>((resolve) => {
      releaseReport = resolve;
    });
    let reportRequests = 0;
    let tileRequests = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/report/country/uk/crime")) {
        reportRequests++;
        await reportGate;
        return new Response(
          '<script>"latestAvailableMonth":"2026-06"</script>',
          { headers: { "content-type": "text/html" } },
        );
      }
      tileRequests++;
      return imageResponse();
    });
    vi.stubGlobal("fetch", fetchMock);

    const responsesPromise = Promise.all([
      createCrystalRoofTileResponse("crime--total", "1", "0", "0"),
      createCrystalRoofTileResponse("crime--type_3", "1", "1", "0"),
    ]);
    await vi.waitFor(() => expect(reportRequests).toBe(1));
    releaseReport();
    const responses = await responsesPromise;

    expect(responses.map(({ status }) => status)).toEqual([200, 200]);
    expect(reportRequests).toBe(1);
    expect(tileRequests).toBe(2);
    expect(fetchMock.mock.calls.map(([input]) => String(input))).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/crime_v2_total\/2026_06\/1\/0\/0\.png$/),
        expect.stringMatching(/crime_v2_type_3\/2026_06\/1\/1\/0\.png$/),
      ]),
    );
  });
});
