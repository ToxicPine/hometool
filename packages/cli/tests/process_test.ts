import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

test("a second interrupt terminates a command that ignores cancellation", async () => {
  const child = Bun.spawn({
    cmd: [
      process.execPath,
      "--eval",
      `
      import { runCli } from "./main.ts";
      import { z } from "zod";
      process.argv = [process.execPath, "fixture.ts", "wait"];
      await runCli("fixture", { wait: {
        description: "wait", options: {},
        argsSchema: z.any(), envSchema: z.any(),
        async run({ signal }) {
          setInterval(() => {}, 1000);
          signal.addEventListener("abort", () => console.log("cancelled"));
          console.log("ready");
          return await new Promise(() => {});
        },
      }});
    `,
    ],
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    stdout: "pipe",
    stderr: "pipe",
  });
  const reader = child.stdout.getReader();
  const text = new TextDecoder();
  try {
    expect(text.decode((await reader.read()).value)).toContain("ready");
    child.kill("SIGINT");
    expect(text.decode((await reader.read()).value)).toContain("cancelled");
    child.kill("SIGINT");
    expect(await child.exited).toBe(130);
  } finally {
    child.kill();
    reader.releaseLock();
    await child.exited;
  }
});
