// TextEncoder is stateless, so every command shares one instance.
export const encoder: TextEncoder = new TextEncoder();

/** Writes text to a byte stream as UTF-8. */
export async function writeText(
  writer: WritableStreamDefaultWriter<Uint8Array>,
  text: string,
): Promise<void> {
  await writer.write(encoder.encode(text));
}

/** Pretty-prints a JSON value with a trailing newline. */
export function writeJson(
  writer: WritableStreamDefaultWriter<Uint8Array>,
  value: unknown,
): Promise<void> {
  return writeText(writer, JSON.stringify(value, null, 2) + "\n");
}
