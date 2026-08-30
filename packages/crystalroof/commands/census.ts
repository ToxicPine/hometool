import { z } from "zod";
import type { CommandDescriptor } from "@hometool/cli/command";
import * as client from "@crystalroof-client/generated/client.ts";
import type { CrystalRoofRequestOptions } from "@crystalroof-client/fetch.ts";
import {
  type ApiResponse,
  callAndEmit,
  environmentHelp,
  envSchema,
} from "../lib/api.ts";
import { maybe, rawOptions, singleValue } from "../lib/args.ts";
import { locationSchema } from "../lib/location.ts";

/**
 * All Census 2021 statistics methods share one shape: a location path
 * parameter plus an optional area_type query parameter whose allowed values
 * depend on the smallest statistical area the table is published for. The
 * `census` command exposes them as one catalogue of datasets, named after the
 * dataset segment of the API path.
 */

const WIDE = ["oa", "lsoa", "msoa", "lad", "region", "country"] as const;
const MEDIUM = ["msoa", "lad", "region", "country"] as const;
const NARROW = ["lad", "region", "country"] as const;

type CensusOperation = (
  location: string,
  params?: { area_type?: string },
  options?: CrystalRoofRequestOptions,
) => Promise<ApiResponse>;

interface CensusDataset {
  readonly category: string;
  readonly areaTypes: readonly string[];
  readonly invoke: CensusOperation;
}

function census(
  category: string,
  areaTypes: readonly string[],
  operation: unknown,
): CensusDataset {
  // The generated operations narrow area_type to their own enum; the CLI
  // validates against `areaTypes` (kept in sync with the generated schemas by
  // the test suite) before calling, so widening the parameter type is safe.
  return { category, areaTypes, invoke: operation as CensusOperation };
}

export const censusDatasets: Readonly<Record<string, CensusDataset>> = {
  // demographics-and-migration
  "age-by-five-year-age-bands": census(
    "demographics-and-migration",
    WIDE,
    client.demographicsAndMigrationAgeByFiveYearAgeBandsPostcodeV1Get,
  ),
  "age-by-single-year": census(
    "demographics-and-migration",
    MEDIUM,
    client.demographicsAndMigrationAgeBySingleYearPostcodeV1Get,
  ),
  "age-by-twenty-year-age-bands": census(
    "demographics-and-migration",
    WIDE,
    client.demographicsAndMigrationAgeByTwentyYearAgeBandsPostcodeV1Get,
  ),
  "age-of-arrival-in-the-uk": census(
    "demographics-and-migration",
    WIDE,
    client.demographicsAndMigrationAgeOfArrivalInTheUkPostcodeV1Get,
  ),
  "country-of-birth-detailed": census(
    "demographics-and-migration",
    NARROW,
    client.demographicsAndMigrationCountryOfBirthDetailedPostcodeV1Get,
  ),
  "country-of-birth": census(
    "demographics-and-migration",
    WIDE,
    client.demographicsAndMigrationCountryOfBirthPostcodeV1Get,
  ),
  "household-composition": census(
    "demographics-and-migration",
    WIDE,
    client.demographicsAndMigrationHouseholdCompositionPostcodeV1Get,
  ),
  "household-size": census(
    "demographics-and-migration",
    WIDE,
    client.demographicsAndMigrationHouseholdSizePostcodeV1Get,
  ),
  "households-by-deprivation-dimensions": census(
    "demographics-and-migration",
    WIDE,
    client
      .demographicsAndMigrationHouseholdsByDeprivationDimensionsByPostcodeV1Get,
  ),
  "legal-partnership-status": census(
    "demographics-and-migration",
    WIDE,
    client.demographicsAndMigrationLegalPartnershipStatusPostcodeV1Get,
  ),
  "length-of-residence": census(
    "demographics-and-migration",
    WIDE,
    client.demographicsAndMigrationLengthOfResidencePostcodeV1Get,
  ),
  "living-arrangements": census(
    "demographics-and-migration",
    MEDIUM,
    client.demographicsAndMigrationLivingArrangementsPostcodeV1Get,
  ),
  "migrant-indicator": census(
    "demographics-and-migration",
    WIDE,
    client.demographicsAndMigrationMigrantIndicatorPostcodeV1Get,
  ),
  "number-of-households": census(
    "demographics-and-migration",
    WIDE,
    client.demographicsAndMigrationNumberOfHouseholdsPostcodeV1Get,
  ),
  "number-of-non-uk-short-term-residents-by-sex": census(
    "demographics-and-migration",
    WIDE,
    client
      .demographicsAndMigrationNumberOfNonUkShortTermResidentsBySexPostcodeV1Get,
  ),
  "passports-held-detailed": census(
    "demographics-and-migration",
    MEDIUM,
    client.demographicsAndMigrationPassportsHeldDetailedPostcodeV1Get,
  ),
  "passports-held": census(
    "demographics-and-migration",
    WIDE,
    client.demographicsAndMigrationPassportsHeldPostcodeV1Get,
  ),
  "population-count": census(
    "demographics-and-migration",
    WIDE,
    client.demographicsAndMigrationPopulationCountPostcodeV1Get,
  ),
  "population-density": census(
    "demographics-and-migration",
    WIDE,
    client.demographicsAndMigrationPopulationDensityPostcodeV1Get,
  ),
  "sex-by-single-year-of-age": census(
    "demographics-and-migration",
    NARROW,
    client.demographicsAndMigrationSexBySingleYearOfAgePostcodeV1Get,
  ),
  "sex": census(
    "demographics-and-migration",
    WIDE,
    client.demographicsAndMigrationSexPostcodeV1Get,
  ),
  "year-of-arrival-in-uk": census(
    "demographics-and-migration",
    WIDE,
    client.demographicsAndMigrationYearOfArrivalInUkPostcodeV1Get,
  ),
  // education
  "highest-level-of-qualification": census(
    "education",
    WIDE,
    client.educationHighestLevelOfQualificationPostcodeV1Get,
  ),
  "schoolchildren-and-full-time-students": census(
    "education",
    WIDE,
    client.educationSchoolchildrenAndFullTimeStudentsPostcodeV1Get,
  ),
  // ethnicity-language-and-religion
  "ethnic-group-detailed": census(
    "ethnicity-language-and-religion",
    MEDIUM,
    client.ethnicityLanguageAndReligionEthnicGroupDetailedPostcodeV1Get,
  ),
  "ethnic-group": census(
    "ethnicity-language-and-religion",
    WIDE,
    client.ethnicityLanguageAndReligionEthnicGroupPostcodeV1Get,
  ),
  "household-language": census(
    "ethnicity-language-and-religion",
    WIDE,
    client.ethnicityLanguageAndReligionHouseholdLanguagePostcodeV1Get,
  ),
  "main-language-detailed": census(
    "ethnicity-language-and-religion",
    NARROW,
    client.ethnicityLanguageAndReligionMainLanguageDetailedPostcodeV1Get,
  ),
  "multi-religion-household": census(
    "ethnicity-language-and-religion",
    WIDE,
    client.ethnicityLanguageAndReligionMultiReligionHouseholdPostcodeV1Get,
  ),
  "multiple-ethnic-group": census(
    "ethnicity-language-and-religion",
    WIDE,
    client.ethnicityLanguageAndReligionMultipleEthnicGroupPostcodeV1Get,
  ),
  "multiple-main-languages-in-household": census(
    "ethnicity-language-and-religion",
    WIDE,
    client
      .ethnicityLanguageAndReligionMultipleMainLanguagesInHouseholdPostcodeV1Get,
  ),
  "national-identity-detailed": census(
    "ethnicity-language-and-religion",
    MEDIUM,
    client.ethnicityLanguageAndReligionNationalIdentityDetailedPostcodeV1Get,
  ),
  "national-identity-uk": census(
    "ethnicity-language-and-religion",
    WIDE,
    client.ethnicityLanguageAndReligionNationalIdentityUkPostcodeV1Get,
  ),
  "proficiency-in-english": census(
    "ethnicity-language-and-religion",
    WIDE,
    client.ethnicityLanguageAndReligionProficiencyInEnglishPostcodeV1Get,
  ),
  "religion-detailed": census(
    "ethnicity-language-and-religion",
    MEDIUM,
    client.ethnicityLanguageAndReligionReligionDetailedPostcodeV1Get,
  ),
  "religion": census(
    "ethnicity-language-and-religion",
    WIDE,
    client.ethnicityLanguageAndReligionReligionByPostcodeV1Get,
  ),
  // health
  "disability": census("health", WIDE, client.healthDisabilityPostcodeV1Get),
  "general-health": census(
    "health",
    WIDE,
    client.healthGeneralHealthPostcodeV1Get,
  ),
  "number-of-disabled-people-in-the-household": census(
    "health",
    WIDE,
    client.healthNumberOfDisabledPeopleInTheHouseholdPostcodeV1Get,
  ),
  "provision-of-unpaid-care": census(
    "health",
    WIDE,
    client.healthProvisionOfUnpaidCarePostcodeV1Get,
  ),
  // housing
  "accommodation-type": census(
    "housing",
    WIDE,
    client.housingAccommodationTypePostcodeV1Get,
  ),
  "car-or-van-availability": census(
    "housing",
    WIDE,
    client.housingCarOrVanAvailabilityPostcodeV1Get,
  ),
  "central-heating": census(
    "housing",
    WIDE,
    client.housingCentralHeatingPostcodeV1Get,
  ),
  "communal-establishment-management-and-type": census(
    "housing",
    MEDIUM,
    client.housingCommunalEstablishmentManagementAndTypePostcodeV1Get,
  ),
  "communal-establishment-residents-by-age-and-sex": census(
    "housing",
    MEDIUM,
    client.housingCommunalEstablishmentResidentsByAgeAndSexPostcodeV1Get,
  ),
  "number-of-bedrooms": census(
    "housing",
    WIDE,
    client.housingNumberOfBedroomsPostcodeV1Get,
  ),
  "number-of-rooms": census(
    "housing",
    WIDE,
    client.housingNumberOfRoomsPostcodeV1Get,
  ),
  "occupancy-rating-for-bedrooms": census(
    "housing",
    WIDE,
    client.housingOccupancyRatingForBedroomsPostcodeV1Get,
  ),
  "occupancy-rating-for-rooms": census(
    "housing",
    WIDE,
    client.housingOccupancyRatingForRoomsPostcodeV1Get,
  ),
  "purpose-of-second-address": census(
    "housing",
    WIDE,
    client.housingPurposeOfSecondAddressPostcodeV1Get,
  ),
  "second-address-indicator": census(
    "housing",
    WIDE,
    client.housingSecondAddressIndicatorPostcodeV1Get,
  ),
  "tenure": census("housing", WIDE, client.housingTenurePostcodeV1Get),
  // sexual-orientation-and-gender-identity
  "gender-identity-detailed": census(
    "sexual-orientation-and-gender-identity",
    NARROW,
    client
      .sexualOrientationAndGenderIdentityGenderIdentityDetailedPostcodeV1Get,
  ),
  "gender-identity": census(
    "sexual-orientation-and-gender-identity",
    MEDIUM,
    client.sexualOrientationAndGenderIdentityGenderIdentityPostcodeV1Get,
  ),
  "sexual-orientation-detailed": census(
    "sexual-orientation-and-gender-identity",
    NARROW,
    client
      .sexualOrientationAndGenderIdentitySexualOrientationDetailedPostcodeV1Get,
  ),
  "sexual-orientation": census(
    "sexual-orientation-and-gender-identity",
    MEDIUM,
    client.sexualOrientationAndGenderIdentitySexualOrientationPostcodeV1Get,
  ),
  // work-and-travel
  "distance-travelled-to-work": census(
    "work-and-travel",
    WIDE,
    client.workAndTravelDistanceTravelledToWorkPostcodeV1Get,
  ),
  "economic-activity-status": census(
    "work-and-travel",
    WIDE,
    client.workAndTravelEconomicActivityStatusPostcodeV1Get,
  ),
  "employment-history": census(
    "work-and-travel",
    WIDE,
    client.workAndTravelEmploymentHistoryPostcodeV1Get,
  ),
  "hours-worked": census(
    "work-and-travel",
    WIDE,
    client.workAndTravelHoursWorkedPostcodeV1Get,
  ),
  "industry": census(
    "work-and-travel",
    MEDIUM,
    client.workAndTravelIndustryPostcodeV1Get,
  ),
  "method-used-to-travel-to-work": census(
    "work-and-travel",
    WIDE,
    client.workAndTravelMethodUsedToTravelToWorkV1Get,
  ),
  "ns-sec-occupation-types-affluence": census(
    "work-and-travel",
    WIDE,
    client.workAndTravelNsSecOccupationTypesAffluencePostcodeV1Get,
  ),
  "occupation-minor-groups": census(
    "work-and-travel",
    MEDIUM,
    client.workAndTravelOccupationMinorGroupsPostcodeV1Get,
  ),
  "occupation": census(
    "work-and-travel",
    WIDE,
    client.workAndTravelOccupationPostcodeV1Get,
  ),
};

function datasetCatalogue(): string {
  const categories = new Map<string, string[]>();
  for (const [name, dataset] of Object.entries(censusDatasets)) {
    const marker = dataset.areaTypes[0];
    const entries = categories.get(dataset.category) ?? [];
    entries.push(`    ${name} (${marker}+)`);
    categories.set(dataset.category, entries);
  }
  return Array.from(categories.entries())
    .map(([category, entries]) => `  ${category}:\n${entries.join("\n")}`)
    .join("\n");
}

const argsSchema = z
  .object({
    options: rawOptions(["area-type"]),
    positionals: z.tuple([z.string(), z.string()], {
      error: "expected exactly two arguments: <dataset> <location>",
    }),
  })
  .transform(({ options, positionals }, ctx) => ({
    dataset: positionals[0],
    location: positionals[1],
    areaType: singleValue(options["area-type"], "area-type", ctx),
  }))
  .pipe(z.object({
    dataset: z.string().refine((name) => name in censusDatasets, {
      error: (issue) =>
        `unknown dataset "${issue.input}"; run 'crystalroof census --help' for the catalogue`,
    }),
    location: locationSchema,
    areaType: maybe(z.string()),
  }))
  .superRefine((args, ctx) => {
    // The unknown-dataset refine above flags but does not abort, so this
    // still runs; guard the lookup or the crash masks the friendly error.
    const dataset = censusDatasets[args.dataset];
    if (
      dataset !== undefined && args.areaType !== undefined &&
      !dataset.areaTypes.includes(args.areaType)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["options", "area-type"],
        message: `dataset ${args.dataset} accepts --area-type values ${
          dataset.areaTypes.join(", ")
        } (default: ${dataset.areaTypes[0]})`,
      });
    }
  });

export const censusCommand = {
  description:
    "Census 2021 statistics for the area around a location (65 datasets)",
  options: {
    "area-type": {
      aliases: ["a"],
      value: "<area>",
      description:
        "Statistical area to report on: oa, lsoa, msoa, lad, region or country (availability depends on the dataset; defaults to the finest available)",
    },
  },
  help: `Arguments:
  <dataset>   Dataset name from the catalogue below
  <location>  UK postcode ("W6 0WW" or w60ww), coordinates as <lat>,<long>
              (51.496105,-0.242921), or a UPRN such as uprn34134534

Datasets, grouped by theme. The marker shows the finest available area type
(and default); every dataset also accepts all coarser area types up to
country, e.g. (oa+) means oa, lsoa, msoa, lad, region and country:

${datasetCatalogue()}

Area types, finest to coarsest: oa (Output Area), lsoa and msoa (Lower/Middle
layer Super Output Area), lad (Local Authority District), region, country.

${environmentHelp}`,
  argsSchema,
  envSchema,
  async run(context) {
    const { dataset, location, areaType } = context.args;
    return await callAndEmit(
      context,
      (options) =>
        censusDatasets[dataset].invoke(
          location,
          areaType === undefined ? undefined : { area_type: areaType },
          options,
        ),
    );
  },
} satisfies CommandDescriptor<typeof argsSchema, typeof envSchema>;
