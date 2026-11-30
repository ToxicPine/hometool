import type { Fetch } from "@hometool/misc/fetch";
import type { CommandDescriptor, RawArgs } from "@hometool/cli/command";

export const testEnv = {
  CRYSTALROOF_API_KEY: "test-api-key",
  CRYSTALROOF_API_URL: "https://api.example.test/customer-api",
};

export interface CapturedRequest {
  url: URL;
  init: RequestInit | undefined;
}

export interface RunResult {
  requests: CapturedRequest[];
  stdout: Uint8Array;
  stdoutText: string;
  stderrText: string;
}

function collectingWriter(chunks: Uint8Array[]) {
  return new WritableStream<Uint8Array>({
    write(chunk) {
      chunks.push(chunk);
    },
  }).getWriter();
}

function concat(chunks: Uint8Array[]): Uint8Array {
  const merged = new Uint8Array(
    chunks.reduce((total, chunk) => total + chunk.length, 0),
  );
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
}

/**
 * Parse raw arguments through the command's schemas and execute it against a
 * stubbed global fetch, capturing requests and output. Argument or
 * environment schema failures throw ZodError; API failures throw whatever
 * the command throws, exactly as the shared CLI runner would see them.
 */
export async function runCommand(
  command: CommandDescriptor,
  raw: RawArgs,
  options: {
    response?: () => Response;
    env?: Record<string, string>;
    signal?: AbortSignal;
  } = {},
): Promise<RunResult> {
  const args = command.argsSchema.parse(raw);
  const env = command.envSchema.parse(options.env ?? testEnv);
  const signal = options.signal ?? new AbortController().signal;
  const requests: CapturedRequest[] = [];
  const stdoutChunks: Uint8Array[] = [];
  const stderrChunks: Uint8Array[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(
    ((input: URL | Request | string, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      requests.push({ url, init });
      if (init?.signal?.aborted) {
        return Promise.reject(
          new DOMException("The signal has been aborted", "AbortError"),
        );
      }
      const response =
        options.response?.() ?? new Response(null, { status: 204 });
      return Promise.resolve(response);
    }) as Fetch,
    { preconnect: originalFetch.preconnect },
  );
  try {
    await command.run({
      args,
      env,
      signal,
      stdout: collectingWriter(stdoutChunks),
      stderr: collectingWriter(stderrChunks),
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
  const stdout = concat(stdoutChunks);
  return {
    requests,
    stdout,
    stdoutText: new TextDecoder().decode(stdout),
    stderrText: new TextDecoder().decode(concat(stderrChunks)),
  };
}

/** Convenience RawArgs builder. */
export function raw(
  positionals: string[],
  options: Record<string, (string | true)[]> = {},
): RawArgs {
  return { options, positionals };
}
