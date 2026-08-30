/**
 * Reads the JSON request body for --request from a file, or from stdin when
 * the source is "-".
 */
export async function readRequestBody(
  source: string,
  stdin: ReadableStream<Uint8Array<ArrayBuffer>>,
  signal: AbortSignal,
): Promise<unknown> {
  const text = source === "-"
    ? await new Response(stdin).text()
    : await Deno.readTextFile(source, { signal });
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(
      `request body from ${
        source === "-" ? "stdin" : source
      } is not valid JSON`,
    );
  }
}

