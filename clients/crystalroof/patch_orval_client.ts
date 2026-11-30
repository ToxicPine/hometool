import { readFile, writeFile } from "node:fs/promises";
const [path] = process.argv.slice(2);

if (path === undefined) {
  throw new Error("usage: patch_orval_client.ts <generated-client>");
}

const source = await readFile(path, "utf8");
const originalImport = "import { crystalRoofFetch } from '../fetch.ts';";
const typedImport =
  "import { crystalRoofFetch, type CrystalRoofRequestOptions } from '../fetch.ts';";

let patched = source.includes(originalImport)
  ? source.replace(originalImport, typedImport)
  : source;

if (!patched.includes(typedImport)) {
  throw new Error(
    "generated client does not contain the expected mutator import",
  );
}

patched = patched
  .replaceAll("options?: RequestInit", "options: CrystalRoofRequestOptions")
  .replaceAll(
    "options?: Parameters<typeof crystalRoofFetch>[1]",
    "options: CrystalRoofRequestOptions",
  )
  .replaceAll(
    /params\?: ([A-Za-z0-9_]+), options: CrystalRoofRequestOptions/g,
    "params: $1 | undefined, options: CrystalRoofRequestOptions",
  )
  .replaceAll(
    "params?: PlanningApplicationsInTileV1GetParams,\n    z: number",
    "params: PlanningApplicationsInTileV1GetParams | undefined,\n    z: number",
  );

// The source document uses example values as OpenAPI defaults. They make the
// generated parameters optional, which is incompatible with the required
// authenticated request options that follow them and is unsafe for callers.
for (const [withDefault, required] of [
  [
    "address: string = 'Flat 1 at GND FLR Charlotte Court, Invermead Close, London, W6 0WW'",
    "address: string",
  ],
  ["id: string = '412d4ea97ea12574b24706899f257ebc'", "id: string"],
  ["z: number = 17", "z: number"],
  ["x: number = 65444", "x: number"],
  ["y: number = 43587", "y: number"],
] as const) {
  patched = patched.replaceAll(withDefault, required);
}

if (
  patched.includes("options?: RequestInit") ||
  patched.includes("options?: Parameters<typeof crystalRoofFetch>[1]")
) {
  throw new Error("generated client still contains optional request options");
}
if (
  /params\?: [A-Za-z0-9_]+, options: CrystalRoofRequestOptions/.test(patched)
) {
  throw new Error(
    "required request options still follow an optional parameter",
  );
}

if (patched !== source) {
  await writeFile(path, patched);
}
