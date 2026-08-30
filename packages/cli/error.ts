import type { z } from "zod";

// Exit codes shared by every command. Packages may add codes of their own
// above these (and document them in their exit-codes help).
export const EXIT_FAILURE = 1;
export const EXIT_USAGE = 2;

/**
 * An error whose message is written for the person running the command.
 *
 * The runner prints `error: <message>` and exits with `exitCode`, so
 * throwing a CliError is the one way for library and command code alike to
 * fail: no stderr plumbing, no ad-hoc `exitCode` properties, and no
 * fabricated ZodErrors to borrow the runner's formatting.
 */
export class CliError extends Error {
  readonly exitCode: number;

  constructor(
    message: string,
    options: { exitCode?: number; cause?: unknown } = {},
  ) {
    super(message, options.cause === undefined ? {} : { cause: options.cause });
    this.name = "CliError";
    this.exitCode = options.exitCode ?? EXIT_FAILURE;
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
