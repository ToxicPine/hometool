import { mkdir, rename, rm } from "node:fs/promises";
import type { DuckDBConnection, DuckDBInstance } from "@duckdb/node-api";
import { CliError, describeError, exciseSecret } from "@hometool/cli/error";
import { basename, dirname, join } from "node:path";
import { z } from "zod";

const CATALOG_ENDPOINT = "https://catalog.h3-hub.foursquare.com/iceberg";
const TOKEN_ENV = "FOURSQUARE_PLACES_TOKEN";

const tokenClaimsSchema = z.object({
  exp: z.number().int().positive(),
});

function decodeClaims(token: string): z.output<typeof tokenClaimsSchema> {
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((part) => part.length === 0)) {
    throw new Error("must be a three-part JWT");
  }
  const encoded = parts[1].replaceAll("-", "+").replaceAll("_", "/");
  const padded = encoded.padEnd(Math.ceil(encoded.length / 4) * 4, "=");
  try {
    return tokenClaimsSchema.parse(JSON.parse(atob(padded)));
  } catch {
    throw new Error("has invalid claims");
  }
}

const placesTokenSchema = z
  .string({
    error: `set ${TOKEN_ENV} to a token from the Foursquare Places Portal`,
  })
  .min(1, { error: `${TOKEN_ENV} must not be empty` })
  .transform((token, ctx) => {
    try {
      const { exp } = decodeClaims(token);
      if (exp <= Date.now() / 1000) {
        ctx.addIssue({ code: "custom", message: `${TOKEN_ENV} has expired` });
        return z.NEVER;
      }
      return token;
    } catch (error: unknown) {
      ctx.addIssue({
        code: "custom",
        message: `${TOKEN_ENV} ${describeError(error)}`,
      });
      return z.NEVER;
    }
  });

export const placesEnvSchema = z
  .object({
    FOURSQUARE_PLACES_TOKEN: placesTokenSchema,
  })
  .transform(({ FOURSQUARE_PLACES_TOKEN }) => ({
    token: FOURSQUARE_PLACES_TOKEN,
  }));

const PLACE_COLUMNS = [
  "fsq_place_id",
  "name",
  "latitude",
  "longitude",
  "country",
  "fsq_category_labels",
  "date_closed",
  "address",
  "locality",
  "postcode",
  "website",
  "tel",
] as const;

function sqlString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

export function buildDownloadSql(
  token: string,
  countries: readonly string[],
  outputFile: string,
): string {
  const countryList = countries.map(sqlString).join(", ");
  return `INSTALL httpfs;
INSTALL iceberg;
LOAD httpfs;
LOAD iceberg;
CREATE SECRET iceberg_secret (TYPE iceberg, TOKEN ${sqlString(token)});
ATTACH 'places' AS places (
  TYPE iceberg,
  SECRET iceberg_secret,
  ENDPOINT ${sqlString(CATALOG_ENDPOINT)}
);
COPY (
  SELECT ${PLACE_COLUMNS.join(", ")}
  FROM places.datasets.places_os
  WHERE country IN (${countryList})
) TO ${sqlString(outputFile)} (FORMAT parquet, COMPRESSION zstd);
`;
}

async function runDuckDb(
  sql: string,
  token: string,
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted();
  let instance: DuckDBInstance | undefined;
  let connection: DuckDBConnection | undefined;
  const interrupt = () => connection?.interrupt();
  try {
    const { DuckDBInstance } = await import("@duckdb/node-api");
    instance = await DuckDBInstance.create();
    connection = await instance.connect();
    signal.throwIfAborted();
    signal.addEventListener("abort", interrupt, { once: true });
    await connection.run(sql);
  } catch (error: unknown) {
    if (signal.aborted) {
      throw error;
    }
    throw new CliError("DuckDB could not download FSQ OS Places", {
      details: exciseSecret(describeError(error), token),
    });
  } finally {
    signal.removeEventListener("abort", interrupt);
    connection?.closeSync();
    instance?.closeSync();
  }
}

interface DownloadPlacesOptions {
  countries: readonly string[];
  outputFile: string;
  token: string;
  signal: AbortSignal;
}

export async function downloadPlaces({
  countries,
  outputFile,
  token,
  signal,
}: DownloadPlacesOptions): Promise<void> {
  const directory = dirname(outputFile);
  const temporary = join(
    directory,
    `.${basename(outputFile)}.${crypto.randomUUID()}.tmp`,
  );
  try {
    await mkdir(directory, { recursive: true });
    await runDuckDb(
      buildDownloadSql(token, countries, temporary),
      token,
      signal,
    );
    await rename(temporary, outputFile);
  } catch (error: unknown) {
    try {
      await rm(temporary);
    } catch {
      // DuckDB may have failed before creating its output.
    }
    if (error instanceof CliError || signal.aborted) {
      throw error;
    }
    throw new CliError(`could not write ${outputFile}`, {
      cause: error,
    });
  }
}
