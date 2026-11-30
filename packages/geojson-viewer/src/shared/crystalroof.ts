export type CrystalRoofBase = "full" | "grey";
export type CrystalRoofMetricId = `${string}--${string}`;
export type MapViewId = "normal" | CrystalRoofMetricId;

export type CrystalRoofViewGroup =
  | "Affluence"
  | "Crime"
  | "Demographics"
  | "Environment"
  | "Noise"
  | "Transport";

export interface CrystalRoofMetricSummary {
  /** The opaque, same-origin tile-layer id used by the viewer. */
  id: CrystalRoofMetricId;
  label: string;
}

export interface CrystalRoofDatasetSummary {
  id: string;
  label: string;
  group: CrystalRoofViewGroup;
  base: CrystalRoofBase;
  metrics: readonly CrystalRoofMetricSummary[];
}

export interface CrystalRoofMetricDefinition extends CrystalRoofMetricSummary {
  /** Relative to CrystalRoof's /layers directory. */
  pathTemplate: string;
}

export interface CrystalRoofDatasetDefinition extends Omit<
  CrystalRoofDatasetSummary,
  "metrics"
> {
  metrics: readonly CrystalRoofMetricDefinition[];
}

interface MetricInput {
  key: string;
  label: string;
  path?: string;
}

function dataset(
  id: string,
  label: string,
  group: CrystalRoofViewGroup,
  base: CrystalRoofBase,
  pathForKey: (key: string) => string,
  inputs: readonly MetricInput[],
): CrystalRoofDatasetDefinition {
  return {
    id,
    label,
    group,
    base,
    metrics: inputs.map(({ key, label, path }) => ({
      id: `${id}--${key}`,
      label,
      pathTemplate: path ?? pathForKey(key),
    })),
  };
}

/**
 * The England/London raster choices exposed by CrystalRoof's report maps.
 *
 * These are deliberately modelled as datasets and metrics instead of one
 * very long list: CrystalRoof itself has the same second dimension (religion,
 * age band, pollutant, etc.) inside each report tab.
 */
export const CRYSTAL_ROOF_DATASETS: readonly CrystalRoofDatasetDefinition[] = [
  dataset(
    "household-income",
    "Household income",
    "Affluence",
    "grey",
    (key) => `household_income_england_wales_${key}/v2`,
    [{ key: "mean", label: "Household mean income" }],
  ),
  dataset(
    "deprivation",
    "Deprivation",
    "Affluence",
    "grey",
    (key) => `deprivation_england_${key}/v2`,
    [
      { key: "imd", label: "Index of Multiple Deprivation" },
      { key: "income", label: "Income Deprivation" },
      { key: "employment", label: "Employment Deprivation" },
      {
        key: "educationSkillsAndTraining",
        label: "Education, Skills and Training Deprivation",
      },
      {
        key: "healthDeprivationAndDisability",
        label: "Health Deprivation and Disability",
      },
      { key: "crime", label: "Crime Deprivation" },
      {
        key: "barriersToHousingAndServices",
        label: "Barriers to Housing and Services",
      },
      { key: "livingEnvironment", label: "Living Environment Deprivation" },
      {
        key: "incomeDeprivationAffectingChildrenIndex",
        label: "Income Deprivation Affecting Children",
      },
      {
        key: "incomeDeprivationAffectingOlderPeople",
        label: "Income Deprivation Affecting Older People",
      },
      {
        key: "childrenAndYoungPeopleSubdomain",
        label: "Children and Young People Sub-domain",
      },
      { key: "adultSkillsSubdomain", label: "Adult Skills Sub-domain" },
      {
        key: "geographicalBarriersSubdomain",
        label: "Geographical Barriers Sub-domain",
      },
      { key: "widerBarriersSubdomain", label: "Wider Barriers Sub-domain" },
      { key: "indoorsSubdomain", label: "Indoors Sub-domain" },
      { key: "outdoorsSubdomain", label: "Outdoors Sub-domain" },
    ],
  ),
  dataset(
    "occupation",
    "Occupation",
    "Affluence",
    "grey",
    (key) => `occupation_${key}/census2021`,
    [
      {
        key: "managerialAdministrativeAndProfessional",
        label: "Managerial and professional",
      },
      { key: "intermediate", label: "Intermediate occupations" },
      { key: "routineAndManual", label: "Routine and manual" },
      {
        key: "neverWorkedAndLongTermUnemployed",
        label: "Never worked, long-term unemployed",
      },
      { key: "fullTimeStudents", label: "Full-time students" },
    ],
  ),
  dataset(
    "qualification",
    "Qualification",
    "Affluence",
    "grey",
    (key) => `qualification_${key}/census2021`,
    [
      { key: "level4andAbove", label: "University degree or higher" },
      { key: "level3", label: "College / A-levels" },
      { key: "apprenticeship", label: "Professional or trade training" },
      { key: "level2", label: "High school graduate" },
      { key: "level1andEntryLevel", label: "Some high school" },
      { key: "noQualifications", label: "No qualification" },
      { key: "other", label: "Other qualification" },
    ],
  ),
  dataset(
    "crime",
    "Crime",
    "Crime",
    "grey",
    (key) => `crime_v2_${key}/$crimeMonth`,
    [
      { key: "total", label: "Overall crimes" },
      { key: "highHarm", label: "High-harm crimes" },
      { key: "type_1", label: "Anti-social behaviour" },
      { key: "type_2", label: "Bicycle theft" },
      { key: "type_3", label: "Burglary" },
      { key: "type_4", label: "Criminal damage and arson" },
      { key: "type_5", label: "Drugs" },
      { key: "type_6", label: "Possession of weapons" },
      { key: "type_7", label: "Public order" },
      { key: "type_8", label: "Robbery" },
      { key: "type_9", label: "Shoplifting" },
      { key: "type_10", label: "Theft from the person" },
      { key: "type_11", label: "Vehicle crime" },
      { key: "type_12", label: "Violence and sexual offences" },
      { key: "type_13", label: "Other crime" },
      { key: "type_14", label: "Other theft" },
    ],
  ),
  dataset(
    "ethnic-makeup",
    "Ethnic makeup",
    "Demographics",
    "grey",
    (key) => `ethnic_makeup_${key}/census2021_v2`,
    [
      { key: "whiteBritish", label: "White British" },
      { key: "whiteIrish", label: "White Irish" },
      { key: "gypsy", label: "Gypsy" },
      { key: "roma", label: "Roma" },
      { key: "otherWhite", label: "Other White" },
      { key: "mixed", label: "Mixed" },
      { key: "indian", label: "Indian" },
      { key: "pakistani", label: "Pakistani" },
      { key: "bangladeshi", label: "Bangladeshi" },
      { key: "chinese", label: "Chinese" },
      { key: "otherAsian", label: "Other Asian" },
      { key: "blackAfrican", label: "Black African" },
      { key: "blackCaribbean", label: "Black Caribbean" },
      { key: "otherBlack", label: "Other Black" },
      { key: "arab", label: "Arab" },
      { key: "other", label: "Other" },
    ],
  ),
  dataset(
    "religion",
    "Religion",
    "Demographics",
    "grey",
    (key) => `religion_${key}/census2021_v2`,
    [
      { key: "christian", label: "Christian" },
      { key: "buddhist", label: "Buddhist" },
      { key: "hindu", label: "Hindu" },
      { key: "jewish", label: "Jewish" },
      { key: "muslim", label: "Muslim" },
      { key: "sikh", label: "Sikh" },
      { key: "other", label: "Other Religion" },
      { key: "noReligion", label: "No Religion" },
      { key: "notStated", label: "Religion Not Stated" },
    ],
  ),
  dataset(
    "residents-age",
    "Residents age",
    "Demographics",
    "grey",
    (key) => `age_band_${key}/census2021_v2`,
    [
      { key: "aged19AndUnder", label: "Aged under 20" },
      { key: "aged20to39", label: "Aged 20 to 39" },
      { key: "aged40to59", label: "Aged 40 to 59" },
      { key: "aged60to79", label: "Aged 60 to 79" },
      { key: "aged80andOver", label: "Aged 80 and over" },
    ],
  ),
  dataset(
    "household-type",
    "Household type",
    "Demographics",
    "grey",
    (key) => `household_type_${key}/census2021_v2`,
    [
      { key: "onePersonHousehold", label: "People living alone" },
      {
        key: "singleFamilyHouseholdAllAged66AndOver",
        label: "Families aged 66+",
      },
      {
        key: "singleFamilyHouseholdNoChildren",
        label: "Families without children",
      },
      {
        key: "singleFamilyHouseholdWithDependentChildren",
        label: "Families with young children",
      },
      {
        key: "singleFamilyHouseholdWithNonDependentChildren",
        label: "Families with adult children at home",
      },
      { key: "singleFamilyHouseholdOther", label: "Other family type" },
      {
        key: "multipleFamiliesOrUnrelatedPeople",
        label: "Extended families or unrelated people",
      },
    ],
  ),
  dataset(
    "air-quality",
    "Air quality",
    "Environment",
    "grey",
    (key) => `air_pollution_${key}/v1`,
    [
      { key: "no2", label: "NO2 level" },
      { key: "pm10", label: "PM10 level" },
      { key: "pm10d", label: "Days exceeding PM10 limit" },
      { key: "pm25", label: "PM2.5 level" },
    ],
  ),
  dataset(
    "flood-risk",
    "Flood risk",
    "Environment",
    "grey",
    (key) => `flood_risk_england_${key}/v1`,
    [
      { key: "frs", label: "Rivers and Sea" },
      { key: "fsw", label: "Surface water" },
    ],
  ),
  dataset(
    "noise",
    "Noise",
    "Noise",
    "full",
    (key) => `noise_transport_${key}_england/v1`,
    [
      {
        key: "aircraft",
        label: "Aircraft noise",
        path: "noise_aircraft_england/v1",
      },
      { key: "combined", label: "Road + Rail noise" },
      { key: "road", label: "Road noise" },
      { key: "rail", label: "Rail noise" },
    ],
  ),
  dataset(
    "transport-accessibility",
    "Public transport accessibility",
    "Transport",
    "grey",
    () => "london_ptal/v1",
    [{ key: "ptal", label: "PTAL" }],
  ),
];

/** Strip upstream paths from the browser bootstrap. */
export function crystalRoofDatasetSummaries(): readonly CrystalRoofDatasetSummary[] {
  return CRYSTAL_ROOF_DATASETS.map(({ id, label, group, base, metrics }) => ({
    id,
    label,
    group,
    base,
    metrics: metrics.map(({ id, label }) => ({ id, label })),
  }));
}

export function crystalRoofMetricDefinition(
  id: string,
): CrystalRoofMetricDefinition | undefined {
  for (const dataset of CRYSTAL_ROOF_DATASETS) {
    const metric = dataset.metrics.find((metric) => metric.id === id);
    if (metric !== undefined) return metric;
  }
}
