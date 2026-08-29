import { z } from "zod";
import type { CommandDescriptor, RawArgs } from "./command.ts";
import { residentialAreas } from "./commands/residential_areas.ts";

const commands = {
  "residential-areas": residentialAreas,
} satisfies Record<string, CommandDescriptor>;

const commandName = z.enum(
  Object.keys(commands) as (keyof typeof commands)[],
);

const encoder = new TextEncoder();

function tokenize(tokens: readonly string[]): RawArgs {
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
    const name = eq === -1 ? body : body.slice(0, eq);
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

function renderIssues(error: z.ZodError): string {
  return error.issues.map((issue) =>
    issue.path.length > 0
      ? `  ${issue.path.map(String).join(".")}: ${issue.message}\n`
      : `  ${issue.message}\n`
  ).join("");
}

function rootHelp(): string {
  const width = Math.max(
    ...Object.keys(commands).map((name) => name.length),
  );
  return [
    "Usage: download-multipolygon <command> [options] [arguments]",
    "",
    "Commands:",
    ...Object.entries(commands).map(([name, command]) =>
      `  ${name.padEnd(width)}  ${command.description}`
    ),
    "",
    "Run 'download-multipolygon <command> --help' for details on a command.",
    "",
  ].join("\n");
}

function commandHelp(
  name: keyof typeof commands,
  command: CommandDescriptor,
): string {
  return `Usage: download-multipolygon ${name} [options] [arguments]\n\n${command.description}.\n\n${command.help}\n`;
}

async function main(
  argv: readonly string[],
  env: Record<string, string>,
  signal: AbortSignal,
  stdout: WritableStreamDefaultWriter<Uint8Array>,
  stderr: WritableStreamDefaultWriter<Uint8Array>,
): Promise<number> {
  const [first, ...rest] = argv;
  if (first === undefined) {
    await stderr.write(encoder.encode(rootHelp()));
    return 2;
  }
  if (first === "--help" || first === "-h") {
    await stdout.write(encoder.encode(rootHelp()));
    return 0;
  }
  const selected = commandName.safeParse(first);
  if (!selected.success) {
    await stderr.write(encoder.encode(
      `error: invalid command\n${renderIssues(selected.error)}`,
    ));
    return 2;
  }
  const command: CommandDescriptor = commands[selected.data];
  const raw = tokenize(rest);
  if (raw.options.help !== undefined || raw.options.h !== undefined) {
    await stdout.write(encoder.encode(commandHelp(selected.data, command)));
    return 0;
  }
  const args = command.argsSchema.safeParse(raw);
  if (!args.success) {
    await stderr.write(encoder.encode(
      `error: invalid arguments\n${renderIssues(args.error)}`,
    ));
    return 2;
  }
  const commandEnv = command.envSchema.safeParse(env);
  if (!commandEnv.success) {
    await stderr.write(encoder.encode(
      `error: invalid environment\n${renderIssues(commandEnv.error)}`,
    ));
    return 2;
  }
  return command.run({
    args: args.data,
    env: commandEnv.data,
    signal,
    stdin: Deno.stdin.readable,
    stdout,
    stderr,
  }).then(() => 0).catch(async (error: unknown) => {
    if (signal.aborted) {
      return 130;
    }
    await stderr.write(
      encoder.encode(
        `error: ${error instanceof Error ? error.message : String(error)}\n`,
      ),
    );
    return 1;
  });
}

if (import.meta.main) {
  const controller = new AbortController();
  const interrupt = () => controller.abort();
  Deno.addSignalListener("SIGINT", interrupt);
  const stdout = Deno.stdout.writable.getWriter();
  const stderr = Deno.stderr.writable.getWriter();
  let code: number;
  try {
    code = await main(
      Deno.args,
      Deno.env.toObject(),
      controller.signal,
      stdout,
      stderr,
    );
  } finally {
    Deno.removeSignalListener("SIGINT", interrupt);
    stdout.releaseLock();
    stderr.releaseLock();
  }
  Deno.exit(code);
}
