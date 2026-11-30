import assert from "node:assert/strict";

export { default as assert } from "node:assert/strict";
export function assertEquals(
  actual: unknown,
  expected: unknown,
  message?: string,
): void {
  assert.deepStrictEqual(
    actual,
    expected,
    message === undefined ? undefined : new Error(message),
  );
}
export function assertNotEquals(
  actual: unknown,
  expected: unknown,
  message?: string,
): void {
  assert.notDeepStrictEqual(
    actual,
    expected,
    message === undefined ? undefined : new Error(message),
  );
}
export function assertMatch(
  value: string,
  pattern: RegExp,
  message?: string,
): void {
  assert.match(
    value,
    pattern,
    message === undefined ? undefined : new Error(message),
  );
}
export function assertNotMatch(
  value: string,
  pattern: RegExp,
  message?: string,
): void {
  assert.doesNotMatch(
    value,
    pattern,
    message === undefined ? undefined : new Error(message),
  );
}
export function assertFalse(
  value: unknown,
  message?: string,
): asserts value is false {
  assert.equal(
    value,
    false,
    message === undefined ? undefined : new Error(message),
  );
}
export function assertStringIncludes(
  value: string,
  substring: string,
  message?: string,
): void {
  assert.ok(
    value.includes(substring),
    message ??
      `${JSON.stringify(value)} must include ${JSON.stringify(substring)}`,
  );
}

type ErrorType<T extends Error> = new (...args: never[]) => T;
function checkError<T extends Error>(
  error: unknown,
  type?: ErrorType<T>,
  message?: string,
): T {
  assert.ok(error instanceof Error, "expected an Error");
  if (type)
    assert.ok(
      error instanceof type,
      `expected ${type.name}, received ${error.constructor.name}`,
    );
  if (message !== undefined) assertStringIncludes(error.message, message);
  return error as T;
}
export function assertThrows<T extends Error = Error>(
  fn: () => unknown,
  type?: ErrorType<T>,
  message?: string,
): T {
  try {
    fn();
  } catch (error) {
    return checkError(error, type, message);
  }
  assert.fail("expected function to throw");
}
export async function assertRejects<T extends Error = Error>(
  fn: () => Promise<unknown>,
  type?: ErrorType<T>,
  message?: string,
): Promise<T> {
  try {
    await fn();
  } catch (error) {
    return checkError(error, type, message);
  }
  assert.fail("expected promise to reject");
}
