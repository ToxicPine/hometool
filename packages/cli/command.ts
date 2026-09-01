import type { z } from "zod";

/**
 * What `parseArgv` produces: one entry per occurrence of an option, `true`
 * standing for an occurrence given as a bare flag.
 */
export interface RawArgs {
  options: Record<string, (string | true)[]>;
  positionals: string[];
}

export interface CommandContext<Args, Env> {
  args: Args;
  env: Env;
  signal: AbortSignal;
  stdout: WritableStreamDefaultWriter<Uint8Array>;
  stderr: WritableStreamDefaultWriter<Uint8Array>;
}

export interface CommandOptionDescriptor {
  aliases?: readonly string[];
  value?: string;
  description: string;
}

type CommandOptionName<ArgsSchema extends z.ZodType> =
  z.input<ArgsSchema> extends { options: infer Options }
    ? Extract<keyof Options, string>
    : string;

export interface CommandDescriptor<
  ArgsSchema extends z.ZodType = z.ZodType,
  EnvSchema extends z.ZodType = z.ZodType,
> {
  description: string;
  /** Text after the command name in its usage line. */
  usage?: string;
  options: Readonly<
    Record<CommandOptionName<ArgsSchema>, CommandOptionDescriptor>
  >;
  help: string;
  argsSchema: ArgsSchema;
  envSchema: EnvSchema;
  run(
    context: CommandContext<z.output<ArgsSchema>, z.output<EnvSchema>>,
  ): Promise<number>;
}
