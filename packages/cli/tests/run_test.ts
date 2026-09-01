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

Deno.test("an unknown command says what was typed and where to look", async () => {
  const { code, stderr } = await run(["dmeo"]);
  assertEquals(code, 2);
  assertEquals(
    stderr,
    "error: unknown command \"dmeo\"\nrun 'demo --help' to see the commands\n",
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
  assertStringIncludes(bare.stderr, "Usage: demo <command> [options]");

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
    stderr,
    "error: command demo claims -h, which the runner reserves for help\n",
  );
});

Deno.test("argument issues are reported in the user's vocabulary", async () => {
  const short = await run(["demo", "--from", "ab"]);
  assertEquals(short.code, 2);
  assertEquals(
    short.stderr,
    "error: invalid arguments\n  --from: must be at least 3 characters\n",
  );

  const madeUp = await run(["demo", "--bogus", "--x=1"]);
  assertEquals(madeUp.code, 2);
  assertEquals(
    madeUp.stderr,
    "error: invalid arguments\n  unknown option --bogus\n  unknown option -x\n",
  );

  const extra = await run(["demo", "here"]);
  assertEquals(extra.code, 2);
  assertEquals(
    extra.stderr,
    "error: invalid arguments\n  positionals: demo takes no arguments\n",
  );
});

Deno.test("a CliError prints its message, its exit code and its causes", async () => {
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
  // CliError links are ours and the walk continues through them; the first
  // foreign link still speaks, but nothing beneath it does — a runtime
  // cause can carry a credentialled URL, and the chain must not go there.
  assertEquals(
    stderr,
    [
      "error: could not save the region",
      "  caused by: the tile cache is read-only",
      "  caused by: permission denied",
      "",
    ].join("\n"),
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
    stderr,
    [
      "error: could not fetch listings",
      "  caused by: fetch failed",
      "",
    ].join("\n"),
  );
});

Deno.test("details are indented and bounded, and the message is not", async () => {
  const failing = command(() => {
    throw new CliError("the API rejected the request", {
      details: "y".repeat(450),
    });
  });
  const { stderr } = await run(["demo"], { commands: { demo: failing } });
  assertEquals(
    stderr,
    [
      "error: the API rejected the request",
      `  ${"y".repeat(400)}…`,
      "",
    ].join("\n"),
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
  assertEquals(stderr, "error: something broke\n");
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
  assertEquals(stderr, "error: interrupted\n");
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
  assertEquals(stderr, "error: half of the parts were written\n");
});
