import type { z } from "zod";

// Exit codes shared by every command. Packages may add codes of their own
// above these (and document them in their exit-codes help).
export const EXIT_FAILURE = 1;
export const EXIT_USAGE = 2;
export const EXIT_INTERRUPTED = 130;

/** The message a thrown value carries, whatever it turned out to be. */
export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * An error whose message is written for the person running the command.
 *
 * The runner prints `error: <message>` and exits with `exitCode`, so
 * throwing a CliError is the one way for library and command code alike to
 * fail: no stderr plumbing, no ad-hoc `exitCode` properties, and no
 * fabricated ZodErrors to borrow the runner's formatting.
 *
 * `message` is this codebase's own vocabulary — never interpolate text a
 * server or runtime composed into it. Foreign prose (an API error body,
 * a driver's message) goes in `details`: the boundary that caught the
 * error delivers it already safe ({@linkcode exciseSecret} where a case
 * calls for it), and the runner only bounds and indents it.
 */
export class CliError extends Error {
  readonly exitCode: number;
  readonly details?: string;

  constructor(
    message: string,
    options: { exitCode?: number; cause?: unknown; details?: string } = {},
  ) {
    // Passed straight through: Error only installs `cause` when the key is
    // present, so an options object without one leaves it uninstalled.
    super(message, options);
    this.name = "CliError";
    this.exitCode = options.exitCode ?? EXIT_FAILURE;
    this.details = options.details;
  }
}

/** One indented `path: message` line per issue, newline-separated. */
export function renderIssues(error: z.ZodError): string {
  return error.issues.map((issue) =>
    issue.path.length > 0
      ? `  ${issue.path.map(String).join(".")}: ${issue.message}`
      : `  ${issue.message}`
  ).join("\n");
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
