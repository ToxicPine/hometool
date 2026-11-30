import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import * as client from "@crystalroof-api-client/generated/client.ts";
import type { CrystalRoofRequestOptions } from "@crystalroof-api-client/fetch.ts";
import {
  type ApiResponse,
  callAndEmit,
  type GeneratedOperation,
  type QueryParams,
} from "../lib/api.ts";
import { environmentHelp, envSchema, exitCodesHelp } from "../lib/env.ts";
import { givenParams, stringOption } from "../lib/options.ts";
import { locationSchema } from "../lib/location.ts";

/**
 * All Census 2021 statistics methods share one shape: a location path
 * parameter plus an optional area_type query parameter whose allowed values
 * depend on the smallest statistical area the table is published for. The
 * `census` command exposes them as one catalogue of datasets, named after the
 * dataset segment of the API path.
 */

// Every table runs from its finest published area up to country; what differs
// is where it starts.
const FROM_OA = ["oa", "lsoa", "msoa", "lad", "region", "country"] as const;
const FROM_MSOA = ["msoa", "lad", "region", "country"] as const;
const FROM_LAD = ["lad", "region", "country"] as const;

interface CensusDataset {
  /** The theme the table belongs to, and the first segment of its API path. */
  readonly theme: string;
  readonly areaTypes: readonly string[];
  readonly invoke: (
    location: string,
    areaType: string | undefined,
    options: CrystalRoofRequestOptions,
  ) => Promise<ApiResponse>;
}

function dataset<Params extends QueryParams>(
  theme: string,
  areaTypes: readonly string[],
  operation: GeneratedOperation<Params>,
): CensusDataset {
  return {
    theme,
    areaTypes,
    invoke: (location, areaType, options) =>
      operation(location, givenParams({ area_type: areaType }), options),
  };
}

export const censusDatasets = {
  // demographics-and-migration
  "age-by-five-year-age-bands": dataset(
    "demographics-and-migration",
    FROM_OA,
    client.demographicsAndMigrationAgeByFiveYearAgeBandsPostcodeV1Get,
  ),
  "age-by-single-year": dataset(
    "demographics-and-migration",
    FROM_MSOA,
    client.demographicsAndMigrationAgeBySingleYearPostcodeV1Get,
  ),
  "age-by-twenty-year-age-bands": dataset(
    "demographics-and-migration",
    FROM_OA,
    client.demographicsAndMigrationAgeByTwentyYearAgeBandsPostcodeV1Get,
  ),
  "age-of-arrival-in-the-uk": dataset(
    "demographics-and-migration",
    FROM_OA,
    client.demographicsAndMigrationAgeOfArrivalInTheUkPostcodeV1Get,
  ),
  "country-of-birth-detailed": dataset(
    "demographics-and-migration",
    FROM_LAD,
    client.demographicsAndMigrationCountryOfBirthDetailedPostcodeV1Get,
  ),
  "country-of-birth": dataset(
    "demographics-and-migration",
    FROM_OA,
    client.demographicsAndMigrationCountryOfBirthPostcodeV1Get,
  ),
  "household-composition": dataset(
    "demographics-and-migration",
    FROM_OA,
    client.demographicsAndMigrationHouseholdCompositionPostcodeV1Get,
  ),
  "household-size": dataset(
    "demographics-and-migration",
    FROM_OA,
    client.demographicsAndMigrationHouseholdSizePostcodeV1Get,
  ),
  "households-by-deprivation-dimensions": dataset(
    "demographics-and-migration",
    FROM_OA,
    client
      .demographicsAndMigrationHouseholdsByDeprivationDimensionsByPostcodeV1Get,
  ),
  "legal-partnership-status": dataset(
    "demographics-and-migration",
    FROM_OA,
    client.demographicsAndMigrationLegalPartnershipStatusPostcodeV1Get,
  ),
  "length-of-residence": dataset(
    "demographics-and-migration",
    FROM_OA,
    client.demographicsAndMigrationLengthOfResidencePostcodeV1Get,
  ),
  "living-arrangements": dataset(
    "demographics-and-migration",
    FROM_MSOA,
    client.demographicsAndMigrationLivingArrangementsPostcodeV1Get,
  ),
  "migrant-indicator": dataset(
    "demographics-and-migration",
    FROM_OA,
    client.demographicsAndMigrationMigrantIndicatorPostcodeV1Get,
  ),
  "number-of-households": dataset(
    "demographics-and-migration",
    FROM_OA,
    client.demographicsAndMigrationNumberOfHouseholdsPostcodeV1Get,
  ),
  "number-of-non-uk-short-term-residents-by-sex": dataset(
    "demographics-and-migration",
    FROM_OA,
    client
      .demographicsAndMigrationNumberOfNonUkShortTermResidentsBySexPostcodeV1Get,
  ),
  "passports-held-detailed": dataset(
    "demographics-and-migration",
    FROM_MSOA,
    client.demographicsAndMigrationPassportsHeldDetailedPostcodeV1Get,
  ),
  "passports-held": dataset(
    "demographics-and-migration",
    FROM_OA,
    client.demographicsAndMigrationPassportsHeldPostcodeV1Get,
  ),
  "population-count": dataset(
    "demographics-and-migration",
    FROM_OA,
    client.demographicsAndMigrationPopulationCountPostcodeV1Get,
  ),
  "population-density": dataset(
    "demographics-and-migration",
    FROM_OA,
    client.demographicsAndMigrationPopulationDensityPostcodeV1Get,
  ),
  "sex-by-single-year-of-age": dataset(
    "demographics-and-migration",
    FROM_LAD,
    client.demographicsAndMigrationSexBySingleYearOfAgePostcodeV1Get,
  ),
  "sex": dataset(
    "demographics-and-migration",
    FROM_OA,
    client.demographicsAndMigrationSexPostcodeV1Get,
  ),
  "year-of-arrival-in-uk": dataset(
    "demographics-and-migration",
    FROM_OA,
    client.demographicsAndMigrationYearOfArrivalInUkPostcodeV1Get,
  ),
  // education
  "highest-level-of-qualification": dataset(
    "education",
    FROM_OA,
    client.educationHighestLevelOfQualificationPostcodeV1Get,
  ),
  "schoolchildren-and-full-time-students": dataset(
    "education",
    FROM_OA,
    client.educationSchoolchildrenAndFullTimeStudentsPostcodeV1Get,
  ),
  // ethnicity-language-and-religion
  "ethnic-group-detailed": dataset(
    "ethnicity-language-and-religion",
    FROM_MSOA,
    client.ethnicityLanguageAndReligionEthnicGroupDetailedPostcodeV1Get,
  ),
  "ethnic-group": dataset(
    "ethnicity-language-and-religion",
    FROM_OA,
    client.ethnicityLanguageAndReligionEthnicGroupPostcodeV1Get,
  ),
  "household-language": dataset(
    "ethnicity-language-and-religion",
    FROM_OA,
    client.ethnicityLanguageAndReligionHouseholdLanguagePostcodeV1Get,
  ),
  "main-language-detailed": dataset(
    "ethnicity-language-and-religion",
    FROM_LAD,
    client.ethnicityLanguageAndReligionMainLanguageDetailedPostcodeV1Get,
  ),
  "multi-religion-household": dataset(
    "ethnicity-language-and-religion",
    FROM_OA,
    client.ethnicityLanguageAndReligionMultiReligionHouseholdPostcodeV1Get,
  ),
  "multiple-ethnic-group": dataset(
    "ethnicity-language-and-religion",
    FROM_OA,
    client.ethnicityLanguageAndReligionMultipleEthnicGroupPostcodeV1Get,
  ),
  "multiple-main-languages-in-household": dataset(
    "ethnicity-language-and-religion",
    FROM_OA,
    client
      .ethnicityLanguageAndReligionMultipleMainLanguagesInHouseholdPostcodeV1Get,
  ),
  "national-identity-detailed": dataset(
    "ethnicity-language-and-religion",
    FROM_MSOA,
    client.ethnicityLanguageAndReligionNationalIdentityDetailedPostcodeV1Get,
  ),
  "national-identity-uk": dataset(
    "ethnicity-language-and-religion",
    FROM_OA,
    client.ethnicityLanguageAndReligionNationalIdentityUkPostcodeV1Get,
  ),
  "proficiency-in-english": dataset(
    "ethnicity-language-and-religion",
    FROM_OA,
    client.ethnicityLanguageAndReligionProficiencyInEnglishPostcodeV1Get,
  ),
  "religion-detailed": dataset(
    "ethnicity-language-and-religion",
    FROM_MSOA,
    client.ethnicityLanguageAndReligionReligionDetailedPostcodeV1Get,
  ),
  "religion": dataset(
    "ethnicity-language-and-religion",
    FROM_OA,
    client.ethnicityLanguageAndReligionReligionByPostcodeV1Get,
  ),
  // health
  "disability": dataset(
    "health",
    FROM_OA,
    client.healthDisabilityPostcodeV1Get,
  ),
  "general-health": dataset(
    "health",
    FROM_OA,
    client.healthGeneralHealthPostcodeV1Get,
  ),
  "number-of-disabled-people-in-the-household": dataset(
    "health",
    FROM_OA,
    client.healthNumberOfDisabledPeopleInTheHouseholdPostcodeV1Get,
  ),
  "provision-of-unpaid-care": dataset(
    "health",
    FROM_OA,
    client.healthProvisionOfUnpaidCarePostcodeV1Get,
  ),
  // housing
  "accommodation-type": dataset(
    "housing",
    FROM_OA,
    client.housingAccommodationTypePostcodeV1Get,
  ),
  "car-or-van-availability": dataset(
    "housing",
    FROM_OA,
    client.housingCarOrVanAvailabilityPostcodeV1Get,
  ),
  "central-heating": dataset(
    "housing",
    FROM_OA,
    client.housingCentralHeatingPostcodeV1Get,
  ),
  "communal-establishment-management-and-type": dataset(
    "housing",
    FROM_MSOA,
    client.housingCommunalEstablishmentManagementAndTypePostcodeV1Get,
  ),
  "communal-establishment-residents-by-age-and-sex": dataset(
    "housing",
    FROM_MSOA,
    client.housingCommunalEstablishmentResidentsByAgeAndSexPostcodeV1Get,
  ),
  "number-of-bedrooms": dataset(
    "housing",
    FROM_OA,
    client.housingNumberOfBedroomsPostcodeV1Get,
  ),
  "number-of-rooms": dataset(
    "housing",
    FROM_OA,
    client.housingNumberOfRoomsPostcodeV1Get,
  ),
  "occupancy-rating-for-bedrooms": dataset(
    "housing",
    FROM_OA,
    client.housingOccupancyRatingForBedroomsPostcodeV1Get,
  ),
  "occupancy-rating-for-rooms": dataset(
    "housing",
    FROM_OA,
    client.housingOccupancyRatingForRoomsPostcodeV1Get,
  ),
  "purpose-of-second-address": dataset(
    "housing",
    FROM_OA,
    client.housingPurposeOfSecondAddressPostcodeV1Get,
  ),
  "second-address-indicator": dataset(
    "housing",
    FROM_OA,
    client.housingSecondAddressIndicatorPostcodeV1Get,
  ),
  "tenure": dataset("housing", FROM_OA, client.housingTenurePostcodeV1Get),
  // sexual-orientation-and-gender-identity
  "gender-identity-detailed": dataset(
    "sexual-orientation-and-gender-identity",
    FROM_LAD,
    client
      .sexualOrientationAndGenderIdentityGenderIdentityDetailedPostcodeV1Get,
  ),
  "gender-identity": dataset(
    "sexual-orientation-and-gender-identity",
    FROM_MSOA,
    client.sexualOrientationAndGenderIdentityGenderIdentityPostcodeV1Get,
  ),
  "sexual-orientation-detailed": dataset(
    "sexual-orientation-and-gender-identity",
    FROM_LAD,
    client
      .sexualOrientationAndGenderIdentitySexualOrientationDetailedPostcodeV1Get,
  ),
  "sexual-orientation": dataset(
    "sexual-orientation-and-gender-identity",
    FROM_MSOA,
    client.sexualOrientationAndGenderIdentitySexualOrientationPostcodeV1Get,
  ),
  // work-and-travel
  "distance-travelled-to-work": dataset(
    "work-and-travel",
    FROM_OA,
    client.workAndTravelDistanceTravelledToWorkPostcodeV1Get,
  ),
  "economic-activity-status": dataset(
    "work-and-travel",
    FROM_OA,
    client.workAndTravelEconomicActivityStatusPostcodeV1Get,
  ),
  "employment-history": dataset(
    "work-and-travel",
    FROM_OA,
    client.workAndTravelEmploymentHistoryPostcodeV1Get,
  ),
  "hours-worked": dataset(
    "work-and-travel",
    FROM_OA,
    client.workAndTravelHoursWorkedPostcodeV1Get,
  ),
  "industry": dataset(
    "work-and-travel",
    FROM_MSOA,
    client.workAndTravelIndustryPostcodeV1Get,
  ),
  "method-used-to-travel-to-work": dataset(
    "work-and-travel",
    FROM_OA,
    client.workAndTravelMethodUsedToTravelToWorkV1Get,
  ),
  "ns-sec-occupation-types-affluence": dataset(
    "work-and-travel",
    FROM_OA,
    client.workAndTravelNsSecOccupationTypesAffluencePostcodeV1Get,
  ),
  "occupation-minor-groups": dataset(
    "work-and-travel",
    FROM_MSOA,
    client.workAndTravelOccupationMinorGroupsPostcodeV1Get,
  ),
  "occupation": dataset(
    "work-and-travel",
    FROM_OA,
    client.workAndTravelOccupationPostcodeV1Get,
  ),
} satisfies Record<string, CensusDataset>;

type DatasetName = keyof typeof censusDatasets;

const datasetNames = Object.keys(censusDatasets) as [
  DatasetName,
  ...DatasetName[],
];

function datasetCatalogue(): string {
  const themes = new Map<string, string[]>();
  for (const [name, entry] of Object.entries(censusDatasets)) {
    const lines = themes.get(entry.theme) ?? [];
    lines.push(`    ${name} (${entry.areaTypes[0]}+)`);
    themes.set(entry.theme, lines);
  }
  return Array.from(themes.entries())
    .map(([theme, lines]) => `  ${theme}:\n${lines.join("\n")}`)
    .join("\n");
}

const argsSchema = z
  .object({
    options: z.strictObject({ "area-type": stringOption("area-type") }),
    positionals: z.tuple([
      z.enum(datasetNames, {
        error: (issue) =>
          `unknown dataset "${issue.input}"; run 'crystalroof-api census --help' for the catalogue`,
      }),
      locationSchema,
    ], { error: "expected exactly two arguments: <dataset> <location>" }),
  })
  .transform(({ options, positionals }, ctx) => {
    const [dataset, location] = positionals;
    const areaType = options["area-type"];
    const { areaTypes } = censusDatasets[dataset];
    if (areaType !== undefined && !areaTypes.includes(areaType)) {
      ctx.addIssue({
        code: "custom",
        path: ["options", "area-type"],
        message: `dataset ${dataset} accepts --area-type values ${
          areaTypes.join(", ")
        } (default: ${areaTypes[0]})`,
      });
      return z.NEVER;
    }
    return { dataset, location, areaType };
  });

let helpText: string | undefined;

export const censusCommand = {
  description:
    `Census 2021 statistics for the area around a location (${datasetNames.length} datasets)`,
  options: {
    "area-type": {
      aliases: ["a"],
      value: "<area>",
      description:
        "Statistical area to report on: oa, lsoa, msoa, lad, region or country (availability depends on the dataset; defaults to the finest available)",
    },
  },
  // Rendering the whole catalogue is work for `census --help` alone, not for
  // every run of every command in the package.
  get help(): string {
    return helpText ??= `Arguments:
  <dataset>   Dataset name from the catalogue below
  <location>  UK postcode ("W6 0WW" or w60ww), coordinates as <lat>,<long>
              (51.496105,-0.242921), or a UPRN such as uprn34134534

Datasets, grouped by theme. The marker shows the finest available area type
(and default); every dataset also accepts all coarser area types up to
country, e.g. (oa+) means oa, lsoa, msoa, lad, region and country:

${datasetCatalogue()}

Area types, finest to coarsest: oa (Output Area), lsoa and msoa (Lower/Middle
layer Super Output Area), lad (Local Authority District), region, country.

${environmentHelp}

${exitCodesHelp}`;
  },
  argsSchema,
  envSchema,
  async run(context) {
    const { dataset, location, areaType } = context.args;
    return await callAndEmit(
      context,
      (options) => censusDatasets[dataset].invoke(location, areaType, options),
    );
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
