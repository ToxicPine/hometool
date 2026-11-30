import type { Fetch } from "@hometool/misc/fetch";
import { z } from "zod";
import {
  CliError,
  type CliErrorOptions,
  retryMetadata,
} from "@hometool/cli/error";

export const EXIT_AUTH = 3;
export const EXIT_NOT_FOUND = 4;

const envelopeSchema = z.object({
  status: z.object({ code: z.number().int() }),
  data: z.unknown(),
});

export interface CrystalRoofWebClient {
  apiUrl: string;
  siteUrl: string;
  userAgent: string;
  wafToken: string;
  signal: AbortSignal;
  fetchImpl?: Fetch;
}

export class CrystalRoofClientError extends CliError {
  readonly status?: number;

  constructor(
    message: string,
    options: CliErrorOptions & { status?: number } = {},
  ) {
    super(message, options);
    this.name = "CrystalRoofClientError";
    this.status = options.status;
  }
}

export function dataApiUrl(client: CrystalRoofWebClient, path: string): URL {
  return new URL(
    client.apiUrl.replace(/\/+$/, "") + "/" + path.replace(/^\/+/, ""),
  );
}

export function siteUrl(client: CrystalRoofWebClient, path: string): URL {
  return new URL(path, client.siteUrl.replace(/\/+$/, "") + "/");
}

async function request(
  client: CrystalRoofWebClient,
  url: URL,
  accept: string,
): Promise<Response> {
  const allowedOrigins = new Set([
    new URL(client.apiUrl).origin,
    new URL(client.siteUrl).origin,
  ]);
  if (!allowedOrigins.has(url.origin)) {
    throw new CrystalRoofClientError(
      `refusing to send the Crystal Roof browser session to ${url.origin}`,
    );
  }
  const fetchImpl = client.fetchImpl ?? fetch;
  try {
    return await fetchImpl(url, {
      headers: {
        accept,
        cookie: `aws-waf-token=${client.wafToken}`,
        referer: client.siteUrl.replace(/\/+$/, "") + "/",
        "user-agent": client.userAgent,
      },
      signal: client.signal,
    });
  } catch (error: unknown) {
    if (client.signal.aborted) {
      throw client.signal.reason;
    }
    throw new CrystalRoofClientError(`request to ${url.host} failed`, {
      cause: error,
    });
  }
}

async function expectSuccess(
  response: Response,
  subject: string,
): Promise<void> {
  const wafAction = response.headers.get("x-amzn-waf-action")?.toLowerCase();
  if (
    response.status === 401 ||
    response.status === 403 ||
    wafAction === "challenge" ||
    wafAction === "captcha" ||
    wafAction === "block"
  ) {
    const metadata = retryMetadata(response);
    await response.body?.cancel();
    throw new CrystalRoofClientError(
      "Crystal Roof rejected the browser session: refresh CRYSTALROOF_CLIENT_AWS_WAF_TOKEN and CRYSTALROOF_CLIENT_USER_AGENT from the same browser profile",
      { exitCode: EXIT_AUTH, ...metadata },
    );
  }
  if (response.status === 404) {
    const metadata = retryMetadata(response);
    await response.body?.cancel();
    throw new CrystalRoofClientError(`${subject} was not found`, {
      exitCode: EXIT_NOT_FOUND,
      ...metadata,
    });
  }
  if (!response.ok) {
    const status = `${response.status} ${response.statusText}`.trim();
    await response.body?.cancel();
    throw new CrystalRoofClientError(`${subject} request failed: ${status}`, {
      status: response.status,
      ...retryMetadata(response),
    });
  }
}

export async function getData<Schema extends z.ZodType>(
  client: CrystalRoofWebClient,
  path: string,
  subject: string,
  dataSchema: Schema,
): Promise<z.output<Schema>> {
  const response = await request(
    client,
    dataApiUrl(client, path),
    "application/json",
  );
  await expectSuccess(response, subject);
  let body: unknown;
  try {
    body = await response.json();
  } catch (error: unknown) {
    throw new CrystalRoofClientError(
      `Crystal Roof returned malformed JSON for ${subject}`,
      { cause: error },
    );
  }
  const parsed = envelopeSchema.safeParse(body);
  if (!parsed.success) {
    throw new CrystalRoofClientError(
      `Crystal Roof returned an unexpected ${subject} response shape`,
    );
  }
  if (parsed.data.status.code < 200 || parsed.data.status.code >= 300) {
    throw new CrystalRoofClientError(
      `${subject} response reported status ${parsed.data.status.code}`,
    );
  }
  const data = dataSchema.safeParse(parsed.data.data);
  if (!data.success) {
    throw new CrystalRoofClientError(
      `Crystal Roof returned an unexpected ${subject} response shape`,
      { cause: data.error },
    );
  }
  return data.data;
}

export async function getSiteText(
  client: CrystalRoofWebClient,
  path: string,
  subject: string,
): Promise<string> {
  const response = await request(client, siteUrl(client, path), "text/html");
  await expectSuccess(response, subject);
  return await response.text();
}
