// Minimal assertion helpers over node:assert. The jsr registry is not
// reachable from every environment this repo builds in, so the tests avoid
// depending on @std/assert.
import nodeAssert from "node:assert/strict";

export function assert(
  condition: unknown,
  message?: string,
): asserts condition {
  nodeAssert.ok(condition, message);
}

export function assertEquals(
  actual: unknown,
  expected: unknown,
  message?: string,
) {
  nodeAssert.deepStrictEqual(actual, expected, message);
}

export function assertMatch(actual: string, pattern: RegExp, message?: string) {
  nodeAssert.match(actual, pattern, message);
}

export function assertNotMatch(
  actual: string,
  pattern: RegExp,
  message?: string,
) {
  nodeAssert.doesNotMatch(actual, pattern, message);
}

export function assertStringIncludes(actual: string, expected: string) {
  nodeAssert.ok(
    actual.includes(expected),
    `expected ${JSON.stringify(actual)} to include ${JSON.stringify(expected)}`,
  );
}

export async function assertRejects(
  fn: () => Promise<unknown>,
  // deno-lint-ignore no-explicit-any
  errorClass: new (...args: any[]) => Error = Error,
  messageIncludes?: string,
): Promise<Error> {
  let caught: unknown;
  try {
    await fn();
  } catch (error) {
    caught = error;
  }
  nodeAssert.ok(caught !== undefined, "expected the promise to reject");
  nodeAssert.ok(
    caught instanceof errorClass,
    `expected rejection with ${errorClass.name}, got ${String(caught)}`,
  );
  if (messageIncludes !== undefined) {
    assertStringIncludes((caught as Error).message, messageIncludes);
  }
  return caught as Error;
}
