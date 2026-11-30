import { z } from "zod";

// Every command here works on files it is pointed at, so none of them reads
// the environment; the runner still parses one, so they all share this.
export const envSchema = z.object({});

export const exitCodesHelp = `Exit codes:
  0 success   1 failure   2 invalid usage   130 interrupted`;
