import { z } from "zod";
import type {
  CommandDescriptor,
  CommandOptionDescriptor,
  RawArgs,
} from "./command.ts";

const encoder = new TextEncoder();

function tokenize(
  tokens: readonly string[],
  optionDescriptors: Readonly<Record<string, CommandOptionDescriptor>>,
  optionAliases: Readonly<Record<string, string>>,
): RawArgs {
  const canonicalOptionNames = new Map<string, string>();
  for (const name of Object.keys(optionDescriptors)) {
    canonicalOptionNames.set(name, name);
  }
  for (const [alias, name] of Object.entries(optionAliases)) {
    canonicalOptionNames.set(alias, name);
  }
  const options: Record<string, unknown[]> = {};
  const positionals: unknown[] = [];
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
    } else if (
      i + 1 < tokens.length &&
      (!tokens[i + 1].startsWith("-") || tokens[i + 1] === "-")
    ) {
      values.push(tokens[++i]);
    } else {
      values.push(true);
    }
  }
  return { options, positionals };
}

function renderOptionHelp(
  options: Readonly<Record<string, CommandOptionDescriptor>>,
  optionAliases: Readonly<Record<string, string>>,
): string {
  const lines = Object.entries(options).map(([name, descriptor]) => {
    const aliases = Object.entries(optionAliases).filter(([, canonical]) =>
      canonical === name
    ).map(([alias]) => alias);
    const flags = [...aliases, name].map((flag) =>
      `${flag.length === 1 ? "-" : "--"}${flag}`
    ).join(", ");
    return {
      label: descriptor.value === undefined
        ? flags
        : `${flags} ${descriptor.value}`,
      description: descriptor.description,
    };
  });
  if (lines.length === 0) {
    return "";
  }
  const width = Math.max(...lines.map(({ label }) => label.length));
  return [
    "Options:",
    ...lines.map(({ label, description }) =>
      `  ${label.padEnd(width)}  ${description}`
    ),
    "",
    "",
  ].join("\n");
}

function renderIssues(error: z.ZodError): string {
  return error.issues.map((issue) =>
    issue.path.length > 0
      ? `  ${issue.path.map(String).join(".")}: ${issue.message}\n`
      : `  ${issue.message}\n`
  ).join("");
}

function renderRootHelp(
  programName: string,
  commands: Record<string, CommandDescriptor>,
): string {
  const width = Math.max(...Object.keys(commands).map((name) => name.length));
  return [
    `Usage: ${programName} <command> [options] [arguments]`,
    "",
    "Commands:",
    ...Object.entries(commands).map(([name, command]) =>
      `  ${name.padEnd(width)}  ${command.description}`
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
  return `Usage: ${programName} ${name} [options] [arguments]\n\n${command.description}.\n\n${
    renderOptionHelp(command.options, command.optionAliases)
  }${command.help}\n`;
}

async function executeCommandLine(
  programName: string,
  commands: Record<string, CommandDescriptor>,
  argv: readonly string[],
  readEnvironment: () => Record<string, string>,
  signal: AbortSignal,
  stdout: WritableStreamDefaultWriter<Uint8Array>,
  stderr: WritableStreamDefaultWriter<Uint8Array>,
): Promise<number> {
  try {
    const commandName = z.enum(Object.keys(commands));
    const [first, ...rest] = argv;
    if (first === undefined) {
      await stderr.write(encoder.encode(renderRootHelp(programName, commands)));
      return 2;
    }
    if (first === "--help" || first === "-h") {
      await stdout.write(encoder.encode(renderRootHelp(programName, commands)));
      return 0;
    }
    const selected = commandName.safeParse(first);
    if (!selected.success) {
      await stderr.write(encoder.encode(
        `error: invalid command\n${renderIssues(selected.error)}`,
      ));
      return 2;
    }
    const command = commands[selected.data];
    if (command === undefined) {
      throw new Error("command registry changed during execution");
    }
    const raw = tokenize(rest, command.options, command.optionAliases);
    if (raw.options.help !== undefined || raw.options.h !== undefined) {
      await stdout.write(encoder.encode(
        renderCommandHelp(programName, selected.data, command),
      ));
      return 0;
    }
    const args = command.argsSchema.safeParse(raw);
    if (!args.success) {
      await stderr.write(encoder.encode(
        `error: invalid arguments\n${renderIssues(args.error)}`,
      ));
      return 2;
    }
    const commandEnv = command.envSchema.safeParse(readEnvironment());
    if (!commandEnv.success) {
      await stderr.write(encoder.encode(
        `error: invalid environment\n${renderIssues(commandEnv.error)}`,
      ));
      return 2;
    }
    await command.run({
      args: args.data,
      env: commandEnv.data,
      signal,
      stdin: Deno.stdin.readable,
      stdout,
      stderr,
    });
    return 0;
  } catch (error: unknown) {
    if (signal.aborted) {
      return 130;
    }
    if (error instanceof z.ZodError) {
      await stderr.write(encoder.encode(
        `error: invalid arguments\n${renderIssues(error)}`,
      ));
      return 2;
    }
    await stderr.write(
      encoder.encode(
        `error: ${error instanceof Error ? error.message : String(error)}\n`,
      ),
    );
    return 1;
  }
}

export async function runCli(
  programName: string,
  commands: Record<string, CommandDescriptor>,
  readEnvironment: () => Record<string, string> = () => ({}),
): Promise<never> {
  const abortController = new AbortController();
  const abortOnInterrupt = () => abortController.abort();
  Deno.addSignalListener("SIGINT", abortOnInterrupt);
  const stdout = Deno.stdout.writable.getWriter();
  const stderr = Deno.stderr.writable.getWriter();
  let exitCode: number;
  try {
    exitCode = await executeCommandLine(
      programName,
      commands,
      Deno.args,
      readEnvironment,
      abortController.signal,
      stdout,
      stderr,
    );
  } finally {
    Deno.removeSignalListener("SIGINT", abortOnInterrupt);
    stdout.releaseLock();
    stderr.releaseLock();
  }
  Deno.exit(exitCode);
}
