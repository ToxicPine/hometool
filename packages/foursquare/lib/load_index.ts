import { CliError } from "@hometool/cli/error";
import { decodeIndex, type PlacesIndex } from "./index_format.ts";
import { type Env, NO_INDEX_LOCATION } from "./env.ts";

/**
 * Settle where the index lives: an explicit --index wins, then the
 * environment's default. Nowhere at all is an error whose message already
 * explains every way to fix it.
 */
export function resolveIndexPath(
  explicit: string | undefined,
  env: Env,
): string {
  const path = explicit ?? env.defaultIndexPath;
  if (path === undefined) {
    throw new CliError(NO_INDEX_LOCATION);
  }
  return path;
}

/**
 * Read and decode the index every query command starts from. A missing
 * file names the command that creates it.
 */
export async function loadIndex(
  explicit: string | undefined,
  env: Env,
): Promise<{ indexPath: string; index: PlacesIndex }> {
  const indexPath = resolveIndexPath(explicit, env);
  let bytes: Uint8Array;
  try {
    bytes = await Deno.readFile(indexPath);
  } catch (error) {
    throw new CliError(
      `no index at ${indexPath} — run 'foursquare build' first`,
      { cause: error },
    );
  }
  return { indexPath, index: decodeIndex(bytes) };
}
