// TextEncoder is stateless, so every command shares one instance.
export const encoder: TextEncoder = new TextEncoder();

/**
 * Pretty-prints a JSON value with a trailing newline. Returns 0 — success —
 * so a command's last line can be `return writeJson(stdout, result)`.
 */
export async function writeJson(
  writer: WritableStreamDefaultWriter<Uint8Array>,
  value: unknown,
): Promise<number> {
  await writer.write(encoder.encode(JSON.stringify(value, null, 2) + "\n"));
  return 0;
}
