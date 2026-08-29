// Minimal assertion helpers over node:assert, since jsr.io (and with it
// @std/assert) is not reachable from every environment this repo builds in.
import { deepStrictEqual, ok } from "node:assert/strict";

export function assert(
  condition: unknown,
  message?: string,
): asserts condition {
  ok(condition, message);
}

export function assertFalse(condition: unknown, message?: string): void {
  ok(!condition, message);
}

export function assertEquals(
  actual: unknown,
  expected: unknown,
  message?: string,
): void {
  deepStrictEqual(actual, expected, message);
}

export async function assertRejects(
  operation: () => Promise<unknown>,
  // deno-lint-ignore no-explicit-any
  errorClass: new (...args: any[]) => Error = Error,
  messageIncludes?: string,
): Promise<Error> {
  try {
    await operation();
  } catch (error: unknown) {
    ok(
      error instanceof errorClass,
      `rejected with ${String(error)}, expected ${errorClass.name}`,
    );
    if (messageIncludes !== undefined) {
      ok(
        (error as Error).message.includes(messageIncludes),
        `error message "${
          (error as Error).message
        }" does not include "${messageIncludes}"`,
      );
    }
    return error as Error;
  }
  throw new Error("expected the operation to reject, but it resolved");
}
