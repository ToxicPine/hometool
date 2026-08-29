import type { z } from "zod";

export interface RawArgs {
  options: Record<string, unknown[]>;
  positionals: unknown[];
}

export interface CommandContext<Args, Env> {
  args: Args;
  env: Env;
  signal: AbortSignal;
  stdin: ReadableStream<Uint8Array<ArrayBuffer>>;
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
