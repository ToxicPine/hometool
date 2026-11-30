import { join } from "node:path";
import { z } from "zod";

// The index is derived data: reproducible from the source parquet, far too big
// to commit, and shared by every query. That makes it cache rather than project
// state, so it lives under XDG_CACHE_HOME unless the environment says otherwise.
// Where it lands is a property of the environment, so the schema settles it;
// --index is an argument and is applied by the command that takes it.
export const envSchema = z
  .object({
    FOURSQUARE_INDEX: z.string().min(1).optional(),
    XDG_CACHE_HOME: z.string().min(1).optional(),
    HOME: z.string().min(1).optional(),
  })
  .transform(({ FOURSQUARE_INDEX, XDG_CACHE_HOME, HOME }) => {
    if (FOURSQUARE_INDEX !== undefined) {
      return { defaultIndexPath: FOURSQUARE_INDEX };
    }
    const cacheHome =
      XDG_CACHE_HOME ?? (HOME === undefined ? undefined : join(HOME, ".cache"));
    return {
      defaultIndexPath:
        cacheHome === undefined
          ? undefined
          : join(cacheHome, "hometool", "foursquare.idx"),
    };
  });

export type Env = z.output<typeof envSchema>;

export const NO_INDEX_LOCATION =
  "nowhere to keep the index: pass --index, or set FOURSQUARE_INDEX, XDG_CACHE_HOME or HOME";

export const envHelp = `Environment:
  FOURSQUARE_INDEX     Where the built index lives
                   (default: $XDG_CACHE_HOME/hometool/foursquare.idx,
                   falling back to $HOME/.cache/hometool/foursquare.idx)`;

export const exitCodesHelp = `Exit codes:
  0 success   1 failure   2 invalid usage   130 interrupted`;
