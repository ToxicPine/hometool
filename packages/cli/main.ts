import type { z } from "zod";
import { writeText } from "@hometool/misc/encoding";
import type {
  CommandDescriptor,
  CommandOptionDescriptor,
  RawArgs,
} from "./command.ts";
import {
  CliError,
  type CliErrorDocument,
  describeError,
  EXIT_FAILURE,
  EXIT_INTERRUPTED,
  EXIT_USAGE,
  renderIssues,
  type RetryMetadata,
} from "./error.ts";

// A descriptor's `value` says whether the option needs one: `<lat,lng>` is
// required, the bracketed `[true|false]` is optional, absent takes none.
function requiresValue(descriptor: CommandOptionDescriptor | undefined) {
  const value = descriptor?.value;
  return value !== undefined && !value.startsWith("[");
}

/**
 * Splits command-line tokens into option occurrences and positionals.
 *
 * An option that requires a value takes the next token whatever it looks
 * like, so `--from -0.5,51.2` is one option with a negative latitude rather
 * than two flags. Options that may go without one keep the cautious
 * lookahead: a dash-leading token is read as the next option instead.
 */
export function parseArgv(
  tokens: readonly string[],
  optionDescriptors: Readonly<Record<string, CommandOptionDescriptor>>,
): RawArgs {
  const canonicalOptionNames = new Map<string, string>();
  for (const [name, descriptor] of Object.entries(optionDescriptors)) {
    canonicalOptionNames.set(name, name);
    for (const alias of descriptor.aliases ?? []) {
      canonicalOptionNames.set(alias, name);
    }
  }
  const options: Record<string, (string | true)[]> = {};
  const positionals: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token === "--") {
      positionals.push(...tokens.slice(i + 1));
      break;
    }
    if (!token.startsWith("-") || token === "-") {
      positionals.push(token);
      continue;
    }
    const body = token.replace(/^--?/, "");
    const eq = body.indexOf("=");
    const rawName = eq === -1 ? body : body.slice(0, eq);
    const name = canonicalOptionNames.get(rawName) ?? rawName;
    const values = (options[name] ??= []);
    if (eq !== -1) {
      values.push(body.slice(eq + 1));
      continue;
    }
    const next = tokens[i + 1];
    const takesNext =
      next !== undefined &&
      next !== "--" &&
      (requiresValue(optionDescriptors[name]) ||
        !next.startsWith("-") ||
        next === "-");
    values.push(takesNext ? tokens[++i] : true);
  }
  return { options, positionals };
}

/**
 * Whether the tokens ask for help. Read before aliases are canonicalised, so
 * a command declaring its own `h` cannot shadow it, and stopping at `--` so a
 * literal `--help` argument stays an argument.
 */
export function asksForHelp(tokens: readonly string[]): boolean {
  for (const token of tokens) {
    if (token === "--") {
      return false;
    }
    if (token === "--help" || token === "-h") {
      return true;
    }
  }
  return false;
}

function flagName(name: string): string {
  return `${name.length === 1 ? "-" : "--"}${name}`;
}

/**
 * Argument issues in the user's vocabulary: `options.from.1` names the second
 * value of what they typed as `--from`, and a key the schema does not know is
 * an option they made up.
 */
export function renderArgsIssues(error: z.ZodError): string {
  return error.issues
    .flatMap((issue) => {
      if (issue.code === "unrecognized_keys") {
        return issue.keys.map((key) => `  unknown option ${flagName(key)}`);
      }
      const path = [...issue.path];
      while (typeof path.at(-1) === "number") {
        path.pop();
      }
      const steps = path.map(String);
      const [first, ...rest] = steps;
      if (first === undefined) {
        return `  ${issue.message}`;
      }
      const label =
        first === "options" && rest.length > 0
          ? [flagName(rest[0]), ...rest.slice(1)].join(".")
          : steps.join(".");
      return `  ${label}: ${issue.message}`;
    })
    .join("\n");
}

function renderOptionHelp(
  options: Readonly<Record<string, CommandOptionDescriptor>>,
): string {
  const lines = Object.entries(options).map(([name, descriptor]) => {
    const flags = [...(descriptor.aliases ?? []), name]
      .map(flagName)
      .join(", ");
    return {
      label:
        descriptor.value === undefined ? flags : `${flags} ${descriptor.value}`,
      description: descriptor.description,
    };
  });
  if (lines.length === 0) {
    return "";
  }
  const width = Math.max(...lines.map(({ label }) => label.length));
  return [
    "Options:",
    ...lines.map(
      ({ label, description }) => `  ${label.padEnd(width)}  ${description}`,
    ),
  ].join("\n");
}

function renderRootHelp(
  programName: string,
  commands: Record<string, CommandDescriptor>,
): string {
  const width = Math.max(
    0,
    ...Object.keys(commands).map((name) => name.length),
  );
  return [
    `Usage: ${programName} <command> [options] [arguments]`,
    "",
    "Commands:",
    ...Object.entries(commands).map(
      ([name, command]) => `  ${name.padEnd(width)}  ${command.description}`,
    ),
    "",
    `Run '${programName} <command> --help' for details on a command.`,
    "",
  ].join("\n");
}

function renderCommandHelp(
  programName: string,
  name: string,
  command: CommandDescriptor,
): string {
  const sections = [
    `Usage: ${programName} ${name} ${command.usage ?? "[options] [arguments]"}`,
    command.description,
    renderOptionHelp(command.options),
    command.help,
  ];
  return sections.filter((section) => section !== "").join("\n\n") + "\n";
}

/**
 * `--help` and `-h` belong to the runner and are read before a command's own
 * options are, so a command claiming either could never be helped.
 */
function reservedOptionNames(
  options: Readonly<Record<string, CommandOptionDescriptor>>,
): string[] {
  return Object.entries(options)
    .flatMap(([name, { aliases }]) => [name, ...(aliases ?? [])])
    .filter((name) => name === "help" || name === "h");
}

/** How much foreign prose an error may carry to the terminal. */
const MAX_DETAILS_LENGTH = 400;

function boundDetails(details: string): string {
  return details.length > MAX_DETAILS_LENGTH
    ? `${details.slice(0, MAX_DETAILS_LENGTH)}…`
    : details;
}

/** A newline-terminated JSON error document shared by every CLI command. */
function renderError(
  message: string,
  options: Omit<CliErrorDocument, "message"> = {},
): string {
  const document: CliErrorDocument = {
    message,
    ...options,
    details:
      options.details === undefined ? undefined : boundDetails(options.details),
  };
  return JSON.stringify(document, null, 2) + "\n";
}

function inheritedRetryMetadata(error: CliError): RetryMetadata {
  const metadata: RetryMetadata = {};
  let current: CliError | undefined = error;
  while (current !== undefined) {
    metadata.retryAfter ??= current.retryAfter;
    current = current.cause instanceof CliError ? current.cause : undefined;
  }
  return metadata;
}

function renderCliError(error: CliError): string {
  return renderError(error.message, {
    details: error.details,
    ...inheritedRetryMetadata(error),
  });
}

export interface CommandLine {
  programName: string;
  commands: Record<string, CommandDescriptor>;
  argv: readonly string[];
  readEnvironment: () => Record<string, string | undefined>;
  signal: AbortSignal;
  stdout: WritableStreamDefaultWriter<Uint8Array>;
  stderr: WritableStreamDefaultWriter<Uint8Array>;
}

/** Runs one command line and reports its exit code, printing nothing else. */
export async function executeCommandLine({
  programName,
  commands,
  argv,
  readEnvironment,
  signal,
  stdout,
  stderr,
}: CommandLine): Promise<number> {
  try {
    const [first, ...rest] = argv;
    if (first === undefined) {
      await writeText(
        stderr,
        renderError("no command provided", {
          details: renderRootHelp(programName, commands).trimEnd(),
        }),
      );
      return EXIT_USAGE;
    }
    if (first === "--help" || first === "-h") {
      await writeText(stdout, renderRootHelp(programName, commands));
      return 0;
    }
    if (!Object.hasOwn(commands, first)) {
      await writeText(
        stderr,
        renderError(`unknown command "${first}"`, {
          details: `run '${programName} --help' to see the commands`,
        }),
      );
      return EXIT_USAGE;
    }
    const command = commands[first];
    const reserved = reservedOptionNames(command.options);
    if (reserved.length > 0) {
      throw new Error(
        `command ${first} claims ${reserved
          .map(flagName)
          .join(" and ")}, which the runner reserves for help`,
      );
    }
    if (asksForHelp(rest)) {
      await writeText(stdout, renderCommandHelp(programName, first, command));
      return 0;
    }
    const args = command.argsSchema.safeParse(parseArgv(rest, command.options));
    if (!args.success) {
      await writeText(
        stderr,
        renderError("invalid arguments", {
          details: renderArgsIssues(args.error),
        }),
      );
      return EXIT_USAGE;
    }
    const commandEnv = command.envSchema.safeParse(readEnvironment());
    if (!commandEnv.success) {
      await writeText(
        stderr,
        renderError("invalid environment", {
          details: renderIssues(commandEnv.error),
        }),
      );
      return EXIT_USAGE;
    }
    return await command.run({
      args: args.data,
      env: commandEnv.data,
      signal,
      stdout,
      stderr,
    });
  } catch (error: unknown) {
    if (error instanceof CliError) {
      await writeText(stderr, renderCliError(error));
      return error.exitCode;
    }
    if (signal.aborted) {
      await writeText(stderr, renderError("interrupted"));
      return EXIT_INTERRUPTED;
    }
    await writeText(stderr, renderError(describeError(error)));
    return EXIT_FAILURE;
  }
}

export async function runCli(
  programName: string,
  commands: Record<string, CommandDescriptor>,
  readEnvironment: () => Record<string, string | undefined> = () => ({}),
): Promise<never> {
  const abortController = new AbortController();
  // Listening suppresses the runtime's default SIGINT handling, so a run() that never
  // polls the signal would be unkillable: the second interrupt is the exit.
  const onInterrupt = () => {
    if (abortController.signal.aborted) {
      process.exit(EXIT_INTERRUPTED);
    }
    abortController.abort();
  };
  process.on("SIGINT", onInterrupt);
  const writer = (stream: NodeJS.WriteStream) =>
    new WritableStream<Uint8Array>({
      write(chunk) {
        return new Promise<void>((resolve, reject) => {
          stream.write(chunk, (error) => (error ? reject(error) : resolve()));
        });
      },
    }).getWriter();
  const stdout = writer(process.stdout);
  const stderr = writer(process.stderr);
  let exitCode: number;
  try {
    exitCode = await executeCommandLine({
      programName,
      commands,
      argv: process.argv.slice(2),
      readEnvironment,
      signal: abortController.signal,
      stdout,
      stderr,
    });
  } finally {
    process.off("SIGINT", onInterrupt);
    stdout.releaseLock();
    stderr.releaseLock();
  }
  process.exit(exitCode);
}
