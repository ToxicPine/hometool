import { setTimeout } from "node:timers/promises";

export interface RetryOptions {
  maxAttempts?: number;
  minTimeout?: number;
  maxTimeout?: number;
  multiplier?: number;
  jitter?: number;
  signal?: AbortSignal;
  isRetriable?: (error: unknown) => boolean;
}

export class RetryError extends Error {
  constructor(cause: unknown) {
    super("Retry attempts exhausted", { cause });
    this.name = "RetryError";
  }
}

/** Retry only failures the caller explicitly considers safe to repeat. */
export async function retry<T>(
  operation: () => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const {
    maxAttempts = 5,
    minTimeout = 1000,
    maxTimeout = 60000,
    multiplier = 2,
    jitter = 1,
    signal,
    isRetriable = () => true,
  } = options;
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    try {
      return await operation();
    } catch (error) {
      signal?.throwIfAborted();
      if (!isRetriable(error)) throw error;
      if (attempt + 1 >= maxAttempts) throw new RetryError(error);
      const backoff = Math.min(maxTimeout, minTimeout * multiplier ** attempt);
      await setTimeout(backoff * (1 - jitter * Math.random()), undefined, {
        signal,
      });
    }
  }
}
