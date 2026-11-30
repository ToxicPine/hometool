import { expect, test } from "bun:test";
import { retry, RetryError } from "../retry.ts";

test("retries transient failures and returns the eventual value", async () => {
  let attempts = 0;
  const value = await retry(
    async () => {
      if (++attempts < 3) throw new Error("try again");
      return "ready";
    },
    { minTimeout: 0, jitter: 0 },
  );
  expect(value).toBe("ready");
  expect(attempts).toBe(3);
});

test("exhaustion retains the last failure as its cause", async () => {
  const cause = new Error("still unavailable");
  let attempts = 0;
  try {
    await retry(
      async () => {
        attempts++;
        throw cause;
      },
      { maxAttempts: 2, minTimeout: 0 },
    );
    throw new Error("expected exhaustion");
  } catch (error) {
    expect(error).toBeInstanceOf(RetryError);
    expect((error as Error).cause).toBe(cause);
    expect(attempts).toBe(2);
  }
});

test("permanent failures escape without being retried", async () => {
  const cause = new Error("invalid session");
  let attempts = 0;
  await expect(
    retry(
      async () => {
        attempts++;
        throw cause;
      },
      {
        isRetriable: () => false,
      },
    ),
  ).rejects.toBe(cause);
  expect(attempts).toBe(1);
});

test("aborting a backoff stops further requests", async () => {
  const controller = new AbortController();
  let attempts = 0;
  const result = retry(
    async () => {
      attempts++;
      throw new Error("retry");
    },
    {
      minTimeout: 60000,
      signal: controller.signal,
    },
  );
  await Bun.sleep(1);
  controller.abort();
  await expect(result).rejects.toThrow();
  expect(attempts).toBe(1);
});
