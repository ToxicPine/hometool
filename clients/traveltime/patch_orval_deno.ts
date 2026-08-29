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
const patched = source.replaceAll(incompatible, compatible);

if (patched !== source) {
  await Deno.writeTextFile(path, patched);
}
