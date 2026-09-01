import { assertEquals, assertStringIncludes } from "@std/assert";
import { executeCommandLine } from "@hometool/cli/main";
import { download } from "../commands/download.ts";
import { buildDownloadSql, placesEnvSchema } from "../lib/places_download.ts";

function token(exp = 2_000_000_000): string {
  const claims = btoa(JSON.stringify({ exp }))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
  return `header.${claims}.signature`;
}

function collect(chunks: string[]) {
  return new WritableStream<Uint8Array>({
    write(chunk) {
      chunks.push(new TextDecoder().decode(chunk));
    },
  }).getWriter();
}

async function runDownload(
  argv: readonly string[],
  environment: Record<string, string> = {},
) {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const code = await executeCommandLine({
    programName: "foursquare",
    commands: { download },
    argv,
    readEnvironment: () => environment,
    signal: new AbortController().signal,
    stdout: collect(stdout),
    stderr: collect(stderr),
  });
  return { code, stdout: stdout.join(""), stderr: stderr.join("") };
}

Deno.test("Places Portal token is required and must be current", () => {
  assertEquals(
    placesEnvSchema.parse({ FOURSQUARE_PLACES_TOKEN: token() }),
    { token: token() },
  );
  assertEquals(placesEnvSchema.safeParse({}).success, false);
  assertEquals(
    placesEnvSchema.safeParse({ FOURSQUARE_PLACES_TOKEN: token(1) }).success,
    false,
  );
});

Deno.test("Places download query filters countries and carries index fields", () => {
  const sql = buildDownloadSql("secret", ["GB", "IE"], "/tmp/out.parquet");
  assertStringIncludes(sql, "FROM places.datasets.places_os");
  assertStringIncludes(sql, "WHERE country IN ('GB', 'IE')");
  assertStringIncludes(sql, "fsq_category_labels");
  assertStringIncludes(sql, "TO '/tmp/out.parquet'");
});

Deno.test("download help uses stdout and errors use stderr", async () => {
  const help = await runDownload(["download", "--help"]);
  assertEquals(help.code, 0);
  assertStringIncludes(help.stdout, "Usage: foursquare download");
  assertEquals(help.stderr, "");

  const invalidArgs = await runDownload(["download", "places.parquet"]);
  assertEquals(invalidArgs.code, 2);
  assertEquals(invalidArgs.stdout, "");
  assertEquals(
    JSON.parse(invalidArgs.stderr).message,
    "invalid arguments",
  );

  const invalidEnv = await runDownload([
    "download",
    "--country",
    "GB",
    "places.parquet",
  ]);
  assertEquals(invalidEnv.code, 2);
  assertEquals(invalidEnv.stdout, "");
  assertEquals(
    JSON.parse(invalidEnv.stderr).message,
    "invalid environment",
  );
});
