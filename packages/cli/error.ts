import type { z } from "zod";

// Exit codes shared by every command. Packages may add codes of their own
// above these (and document them in their exit-codes help).
export const EXIT_FAILURE = 1;
export const EXIT_USAGE = 2;
export const EXIT_INTERRUPTED = 130;

export interface RetryMetadata {
  /**
   * Absolute earliest retry time, or null when retrying is appropriate but
   * the server supplied no usable schedule. Omitted when retrying is not
   * advised.
   */
  retryAfter?: string | null;
}

export interface CliErrorOptions extends RetryMetadata {
  exitCode?: number;
  cause?: unknown;
  details?: string;
}

/** The complete JSON value emitted for a failed command. */
export interface CliErrorDocument extends RetryMetadata {
  message: string;
  details?: string;
}

/**
 * Turns an HTTP status and Retry-After header into stable CLI metadata.
 *
 * A rate limit is retryable even when the server omitted a schedule. A
 * Retry-After header also makes any status retryable: the server has explicitly
 * asked the caller to come back later. Other transient statuses are left to
 * operation-specific code, which knows whether replaying its request is safe.
 * Both delta-seconds and HTTP-date spellings from RFC 9110 are accepted.
 */
export function retryMetadata(
  response: Pick<Response, "status" | "headers">,
  now: number = Date.now(),
): RetryMetadata {
  const metadata: RetryMetadata = {};
  const value = response.headers.get("retry-after")?.trim();
  if (response.status === 429 || value !== undefined) {
    metadata.retryAfter = null;
  }
  if (value === undefined) {
    return metadata;
  }

  if (/^\d+$/.test(value)) {
    const seconds = Number(value);
    if (Number.isSafeInteger(seconds)) {
      const timestamp = now + seconds * 1_000;
      if (Math.abs(timestamp) <= 8.64e15) {
        metadata.retryAfter = new Date(timestamp).toISOString();
      }
    }
    return metadata;
  }

  const timestamp = Date.parse(value);
  if (!Number.isNaN(timestamp)) {
    metadata.retryAfter = new Date(timestamp).toISOString();
  }
  return metadata;
}

/** The message a thrown value carries, whatever it turned out to be. */
export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * An error whose message is written for the person running the command.
 *
 * The runner prints a JSON error document on stderr and exits with `exitCode`,
 * so throwing a CliError is the one way for library and command code alike
 * to fail: no stderr plumbing, no ad-hoc `exitCode` properties, and no
 * fabricated ZodErrors to borrow the runner's formatting.
 *
 * `message` is this codebase's own vocabulary — never interpolate text a
 * server or runtime composed into it. Foreign prose (an API error body,
 * a driver's message) goes in `details`: the boundary that caught the
 * error delivers it already safe ({@linkcode exciseSecret} where a case
 * calls for it), and the runner only bounds and serializes it.
 */
export class CliError extends Error {
  readonly exitCode: number;
  readonly details?: string;
  readonly retryAfter?: string | null;

  constructor(message: string, options: CliErrorOptions = {}) {
    // Passed straight through: Error only installs `cause` when the key is
    // present, so an options object without one leaves it uninstalled.
    super(message, options);
    this.name = "CliError";
    this.exitCode = options.exitCode ?? EXIT_FAILURE;
    this.details = options.details;
    this.retryAfter = options.retryAfter;
  }
}

/** One indented `path: message` line per issue, newline-separated. */
export function renderIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) =>
      issue.path.length > 0
        ? `  ${issue.path.map(String).join(".")}: ${issue.message}`
        : `  ${issue.message}`,
    )
    .join("\n");
}

/**
 * Removes one known credential from prose about to be relayed, verbatim
 * and percent-encoded. This is exact-value excision for an enumerated
 * case — a server echoing back the request URL that carried the
 * credential — applied by the boundary that knows both the case and the
 * value. It is not a channel-wide scrubber; text with no such case never
 * passes through it.
 */
export function exciseSecret(text: string, secret: string): string {
  if (secret === "") {
    return text;
  }
  return text
    .replaceAll(secret, "[redacted]")
    .replaceAll(encodeURIComponent(secret), "[redacted]");
}
