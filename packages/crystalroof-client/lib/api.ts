import type { CrystalRoofWebClient } from "./http.ts";
import { EXIT_USAGE } from "@hometool/cli/error";
import {
  type CalendarMonth,
  calendarMonthSchema,
  type CrimeMonth,
  type CrimeWindowMonths,
} from "./crime_month.ts";
import { CrystalRoofClientError, getData, getSiteText } from "./http.ts";
import type { Postcode } from "./postcode.ts";
import {
  type AutosuggestData,
  autosuggestSchema,
  type CrimeData,
  crimeSchema,
  type GeographyData,
  geographySchema,
  type NearbyCrimeData,
  nearbyCrimeSchema,
  schemaForSection,
  type Section,
  type SectionData,
} from "./schemas.ts";

export const sectionPaths = {
  overview: "overview/postcode/v5",
  affluence: "affluence/postcode/v2",
  amenities: "amenities/postcode/v2",
  demographics: "demographics/postcode/v2",
  environment: "environment/postcode/v2",
  noise: "noise/postcode/v1",
  transport: "transport/postcode/v2",
  schools: "schools/postcode/v1",
} as const satisfies Record<Section, string>;

export type { Section } from "./schemas.ts";

export function fetchSection<Name extends Section>(
  client: CrystalRoofWebClient,
  section: Name,
  postcode: Postcode,
): Promise<SectionData<Name>> {
  return getData(
    client,
    `${sectionPaths[section]}/${encodeURIComponent(postcode)}`,
    `${section} data for ${postcode}`,
    schemaForSection(section),
  );
}

export function fetchGeography(
  client: CrystalRoofWebClient,
  postcode: Postcode,
): Promise<GeographyData> {
  return getData(
    client,
    `geography/postcode/v3/${encodeURIComponent(postcode)}`,
    `geography for ${postcode}`,
    geographySchema,
  );
}

export function fetchAutosuggest(
  client: CrystalRoofWebClient,
  query: string,
): Promise<AutosuggestData> {
  return getData(
    client,
    `autosuggest/v2/${encodeURIComponent(query.trim())}`,
    `suggestions for ${query.trim()}`,
    autosuggestSchema,
  );
}

export async function latestCrimeMonth(
  client: CrystalRoofWebClient,
  postcode: Postcode,
): Promise<CalendarMonth> {
  const html = await getSiteText(
    client,
    `/report/postcode/${encodeURIComponent(postcode)}/crime`,
    `crime report for ${postcode}`,
  );
  const match = /"latestAvailableMonth":"(\d{4}-\d{2})"/.exec(html);
  if (match?.[1] === undefined) {
    throw new CrystalRoofClientError(
      "Crystal Roof's crime page did not expose a latest available month",
    );
  }
  return calendarMonthSchema.parse(match[1]);
}

export async function resolveCrimeMonth(
  client: CrystalRoofWebClient,
  postcode: Postcode,
  month: CrimeMonth,
): Promise<CalendarMonth> {
  const latest = await latestCrimeMonth(client, postcode);
  if (month === "latest") {
    return latest;
  }
  if (month > latest) {
    throw new CrystalRoofClientError(
      `crime data is only available through ${latest}; --month ${month} is later`,
      { exitCode: EXIT_USAGE },
    );
  }
  return month;
}

export async function fetchCrime(
  client: CrystalRoofWebClient,
  postcode: Postcode,
  month: CrimeMonth,
): Promise<CrimeData> {
  const resolvedMonth = await resolveCrimeMonth(client, postcode, month);
  const subject = `crime data for ${postcode} in ${resolvedMonth}`;
  try {
    return await getData(
      client,
      `crime/postcode/v2/${resolvedMonth}/${encodeURIComponent(postcode)}`,
      subject,
      crimeSchema,
    );
  } catch (error: unknown) {
    throw explicitCrimeFailure(error, subject, month);
  }
}

export async function fetchNearbyCrime(
  client: CrystalRoofWebClient,
  postcode: Postcode,
  month: CrimeMonth,
  months: CrimeWindowMonths,
): Promise<NearbyCrimeData> {
  const resolvedMonth = await resolveCrimeMonth(client, postcode, month);
  const subject = `nearby crime for ${postcode} in ${resolvedMonth}`;
  try {
    return await getData(
      client,
      `crime/nearby/postcode/v1/${resolvedMonth}/${months}/${encodeURIComponent(
        postcode,
      )}`,
      subject,
      nearbyCrimeSchema,
    );
  } catch (error: unknown) {
    throw explicitCrimeFailure(error, subject, month);
  }
}

function explicitCrimeFailure(
  error: unknown,
  subject: string,
  requestedMonth: CrimeMonth,
): unknown {
  if (
    requestedMonth !== "latest" &&
    error instanceof CrystalRoofClientError &&
    error.status !== undefined &&
    error.status >= 500
  ) {
    return new CrystalRoofClientError(
      `${subject} request failed upstream with status ${error.status}; try --month latest or retry later`,
      {
        status: error.status,
        retryAfter: error.retryAfter ?? null,
      },
    );
  }
  return error;
}
