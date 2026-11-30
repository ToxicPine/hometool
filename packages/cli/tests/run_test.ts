import { assertEquals, assertStringIncludes } from "@std/assert";
import { z } from "zod";
import type { CommandDescriptor } from "../command.ts";
import { CliError } from "../error.ts";
import { executeCommandLine } from "../main.ts";

const argsSchema = z.object({
  options: z.strictObject({
    // Deliberately worded without the flag: the runner is what turns the
    // issue path `options.from.0` into the `--from` the user typed.
    from: z.array(z.string().min(3, { error: "must be at least 3 characters" }))
      .optional(),
  }),
  positionals: z.tuple([], { error: "demo takes no arguments" }),
});

const envSchema = z.object({});

function command(
  run: CommandDescriptor<typeof argsSchema, typeof envSchema>["run"],
  options: CommandDescriptor["options"] = {
    from: { aliases: ["f"], value: "<lat,lng>", description: "Origin" },
  },
): CommandDescriptor {
  return {
    description: "A demonstration",
    options,
    help: "More about demo.",
    argsSchema,
    envSchema,
    run,
  } satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
}

const ok = command(() => Promise.resolve(0));

function collect(chunks: string[]) {
  return new WritableStream<Uint8Array>({
    write(chunk) {
      chunks.push(new TextDecoder().decode(chunk));
    },
  }).getWriter();
}

async function run(
  argv: string[],
  options: {
    commands?: Record<string, CommandDescriptor>;
    signal?: AbortSignal;
  } = {},
) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await executeCommandLine({
    programName: "demo",
    commands: options.commands ?? { demo: ok },
    argv,
    readEnvironment: () => ({}),
    signal: options.signal ?? new AbortController().signal,
    stdout: collect(out),
    stderr: collect(err),
  });
  return { code, stdout: out.join(""), stderr: err.join("") };
}

function errorDocument(stderr: string) {
  return JSON.parse(stderr) as Record<string, unknown>;
}

Deno.test("an unknown command says what was typed and where to look", async () => {
  const { code, stderr } = await run(["dmeo"]);
  assertEquals(code, 2);
  assertEquals(
    errorDocument(stderr),
    {
      message: 'unknown command "dmeo"',
      details: "run 'demo --help' to see the commands",
    },
  );
});

Deno.test("a command may provide an explicit usage suffix", async () => {
  const explicit = { ...ok, usage: "[--from <lat,lng>] <place>" };
  const result = await run(["demo", "--help"], {
    commands: { demo: explicit },
  });
  assertStringIncludes(
    result.stdout,
    "Usage: demo demo [--from <lat,lng>] <place>",
  );
});

Deno.test("help goes to stdout, and no command at all is a usage error", async () => {
  const bare = await run([]);
  assertEquals(bare.code, 2);
  assertEquals(bare.stdout, "");
  assertEquals(errorDocument(bare.stderr).message, "no command provided");
  assertStringIncludes(
    String(errorDocument(bare.stderr).details),
    "Usage: demo <command> [options]",
  );

  const root = await run(["--help"]);
  assertEquals(root.code, 0);
  assertStringIncludes(root.stdout, "  demo  A demonstration");

  const one = await run(["demo", "--help"]);
  assertEquals(one.code, 0);
  assertEquals(
    one.stdout,
    [
      "Usage: demo demo [options] [arguments]",
      "",
      "A demonstration",
      "",
      "Options:",
      "  -f, --from <lat,lng>  Origin",
      "",
      "More about demo.",
      "",
    ].join("\n"),
  );
});

// A command claiming --help or -h could never be helped, so the registry is
// wrong rather than the user.
Deno.test("a command may not claim the runner's help flags", async () => {
  const claimsHelp = command(() => Promise.resolve(0), {
    hint: { aliases: ["h"], value: "<text>", description: "Hint" },
  });
  const { code, stderr } = await run(["demo"], {
    commands: { demo: claimsHelp },
  });
  assertEquals(code, 1);
  assertEquals(
    errorDocument(stderr),
    {
      message: "command demo claims -h, which the runner reserves for help",
    },
  );
});

Deno.test("argument issues are reported in the user's vocabulary", async () => {
  const short = await run(["demo", "--from", "ab"]);
  assertEquals(short.code, 2);
  assertEquals(
    errorDocument(short.stderr),
    {
      message: "invalid arguments",
      details: "  --from: must be at least 3 characters",
    },
  );

  const madeUp = await run(["demo", "--bogus", "--x=1"]);
  assertEquals(madeUp.code, 2);
  assertEquals(
    errorDocument(madeUp.stderr),
    {
      message: "invalid arguments",
      details: "  unknown option --bogus\n  unknown option -x",
    },
  );

  const extra = await run(["demo", "here"]);
  assertEquals(extra.code, 2);
  assertEquals(
    errorDocument(extra.stderr),
    {
      message: "invalid arguments",
      details: "  positionals: demo takes no arguments",
    },
  );
});

Deno.test("a CliError uses its exit code without duplicating it in JSON", async () => {
  const failing = command(() => {
    throw new CliError("could not save the region", {
      exitCode: 4,
      cause: new CliError("the tile cache is read-only", {
        cause: new Error("permission denied", { cause: "EACCES" }),
      }),
    });
  });
  const { code, stderr } = await run(["demo"], {
    commands: { demo: failing },
  });
  assertEquals(code, 4);
  // Causes remain internal. A runtime cause can carry a credentialled URL,
  // and a wrapper must deliberately promote useful context into details.
  assertEquals(
    errorDocument(stderr),
    {
      message: "could not save the region",
    },
  );
});

Deno.test("a foreign cause's own chain is never printed", async () => {
  const failing = command(() => {
    throw new CliError("could not fetch listings", {
      cause: new TypeError("fetch failed", {
        cause: new Error("https://api.example/v1?api_key=SECRETVALUE failed"),
      }),
    });
  });
  const { stderr } = await run(["demo"], { commands: { demo: failing } });
  assertEquals(
    errorDocument(stderr),
    {
      message: "could not fetch listings",
    },
  );
});

Deno.test("details are bounded, and the message is not", async () => {
  const failing = command(() => {
    throw new CliError("the API rejected the request", {
      details: "y".repeat(450),
    });
  });
  const { stderr } = await run(["demo"], { commands: { demo: failing } });
  assertEquals(
    errorDocument(stderr),
    {
      message: "the API rejected the request",
      details: `${"y".repeat(400)}…`,
    },
  );
});

// The asymmetry is deliberate: a plain Error's causes are whatever the
// runtime threw, and those can carry credentialled URLs.
Deno.test("a plain Error prints its message and nothing behind it", async () => {
  const failing = command(() => {
    throw new Error("something broke", {
      cause: new Error("https://api.example/v1?key=secret failed"),
    });
  });
  const { code, stderr } = await run(["demo"], {
    commands: { demo: failing },
  });
  assertEquals(code, 1);
  assertEquals(errorDocument(stderr), {
    message: "something broke",
  });
});

// An error racing the interrupt used to be swallowed with no output at all.
Deno.test("an interrupted run still says so", async () => {
  const controller = new AbortController();
  const failing = command(() => {
    controller.abort();
    throw new DOMException("The signal has been aborted", "AbortError");
  });
  const { code, stderr } = await run(["demo"], {
    commands: { demo: failing },
    signal: controller.signal,
  });
  assertEquals(code, 130);
  assertEquals(errorDocument(stderr), {
    message: "interrupted",
  });
});

Deno.test("a CliError still speaks even when the interrupt beat it", async () => {
  const controller = new AbortController();
  const failing = command(() => {
    controller.abort();
    throw new CliError("half of the parts were written");
  });
  const { code, stderr } = await run(["demo"], {
    commands: { demo: failing },
    signal: controller.signal,
  });
  assertEquals(code, 1);
  assertEquals(errorDocument(stderr), {
    message: "half of the parts were written",
  });
});

Deno.test("retry metadata is present in the JSON error document", async () => {
  const failing = command(() => {
    throw new CliError("the API rate limit was reached", {
      retryAfter: "2026-09-01T00:00:30.000Z",
    });
  });
  const { stderr } = await run(["demo"], { commands: { demo: failing } });
  assertEquals(errorDocument(stderr), {
    message: "the API rate limit was reached",
    retryAfter: "2026-09-01T00:00:30.000Z",
  });
});

Deno.test("an unscheduled retry is represented by null", async () => {
  const failing = command(() => {
    throw new CliError("the API rate limit was reached", {
      retryAfter: null,
    });
  });
  const { stderr } = await run(["demo"], { commands: { demo: failing } });
  assertEquals(errorDocument(stderr), {
    message: "the API rate limit was reached",
    retryAfter: null,
  });
});

Deno.test("wrapping a retryable CliError does not hide its metadata", async () => {
  const failing = command(() => {
    throw new CliError("could not finish the batch", {
      cause: new CliError("the API rate limit was reached", {
        retryAfter: "2026-09-01T00:00:30.000Z",
      }),
    });
  });
  const { stderr } = await run(["demo"], { commands: { demo: failing } });
  assertEquals(errorDocument(stderr), {
    message: "could not finish the batch",
    retryAfter: "2026-09-01T00:00:30.000Z",
  });
});
