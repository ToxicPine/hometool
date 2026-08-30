const [path] = Deno.args;

if (path === undefined) {
  throw new Error("usage: patch_orval_deno.ts <generated-client>");
}

const source = await Deno.readTextFile(path);

// Orval currently narrows the DOM HeadersInit union but not Deno's iterable
// variant: https://github.com/orval-labs/orval/issues/3880
const incompatible = `    if (Array.isArray(h)) return Object.fromEntries(h);
    return h;`;
const compatible = `    if (Symbol.iterator in Object(h)) {
      return Object.fromEntries(
        h as Iterable<readonly [string, string]>,
      );
    }
    return h as Record<string, string | readonly string[]>;`;

if (source.includes(compatible)) {
  Deno.exit();
}

if (!source.includes(incompatible)) {
  throw new Error(
    "generated client does not contain the expected Orval HeadersInit helper",
  );
}

await Deno.writeTextFile(path, source.replaceAll(incompatible, compatible));
