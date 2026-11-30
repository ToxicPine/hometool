import { z } from "zod";

const nullableNumber = z.number().nullable();
const nullableString = z.string().nullable();
const pointSchema = z.tuple([z.number(), z.number()]);

const ageBandSchema = z
  .object({
    aged19AndUnder: z.number(),
    aged20to39: z.number(),
    aged40to59: z.number(),
    aged60to79: z.number(),
    aged80andOver: z.number(),
    total: z.number(),
  })
  .catchall(z.number());

const ethnicGroupSchema = z
  .object({
    african: z.number().optional(),
    arab: z.number().optional(),
    bangladeshi: z.number().optional(),
    blackAfrican: z.number().optional(),
    blackCaribbean: z.number().optional(),
    caribbeanOrBlack: z.number().optional(),
    chinese: z.number().optional(),
    filipino: z.number().optional(),
    gypsy: z.number().optional(),
    gypsyTraveller: z.number().optional(),
    indian: z.number().optional(),
    irishTraveller: z.number().optional(),
    mixed: z.number().optional(),
    other: z.number().optional(),
    otherAsian: z.number().optional(),
    otherBlack: z.number().optional(),
    otherWhite: z.number().optional(),
    otherWhiteBritish: z.number().optional(),
    pakistani: z.number().optional(),
    roma: z.number().optional(),
    white: z.number().optional(),
    whiteBritish: z.number().optional(),
    whiteIrish: z.number().optional(),
    whitePolish: z.number().optional(),
    whiteScottish: z.number().optional(),
    total: z.number(),
  })
  .catchall(z.number());

const religionSchema = z
  .object({
    buddhist: z.number().optional(),
    catholic: z.number().optional(),
    christian: z.number().optional(),
    churchOfIreland: z.number().optional(),
    churchOfScotland: z.number().optional(),
    hindu: z.number().optional(),
    jewish: z.number().optional(),
    methodistChurchInIreland: z.number().optional(),
    muslim: z.number().optional(),
    noReligion: z.number().optional(),
    notStated: z.number().optional(),
    other: z.number().optional(),
    otherChristian: z.number().optional(),
    pagan: z.number().optional(),
    presbyterianChurchInIreland: z.number().optional(),
    romanCatholic: z.number().optional(),
    sikh: z.number().optional(),
    total: z.number(),
  })
  .catchall(z.number());

const householdTypeSchema = z
  .object({
    extendedFamiliesOrUnrelated: z.number().optional(),
    familiesAged66AndOver: z.number().optional(),
    familiesWithAdultChildren: z.number().optional(),
    familiesWithYoungChildren: z.number().optional(),
    familiesWithoutChildren: z.number().optional(),
    multipleFamiliesOrUnrelatedPeople: z.number().optional(),
    onePersonHousehold: z.number().optional(),
    peopleLivingAlone: z.number().optional(),
    singleFamilyHouseholdAllAged66AndOver: z.number().optional(),
    singleFamilyHouseholdNoChildren: z.number().optional(),
    singleFamilyHouseholdOther: z.number().optional(),
    singleFamilyHouseholdWithDependentChildren: z.number().optional(),
    singleFamilyHouseholdWithNonDependentChildren: z.number().optional(),
    total: z.number(),
  })
  .catchall(z.number());

const qualificationFields = {
  apprenticeship: z.number().optional(),
  collegeOrALevels: z.number().optional(),
  collegeOrSubDegree: z.number().optional(),
  highSchoolGraduate: z.number().optional(),
  level1andEntryLevel: z.number().optional(),
  level2: z.number().optional(),
  level3: z.number().optional(),
  level4andAbove: z.number().optional(),
  lowerSchool: z.number().optional(),
  noQualifications: z.number(),
  other: z.number().optional(),
  professionalOrTradeTraining: z.number().optional(),
  someHighSchool: z.number().optional(),
  universityDegreeOrHigher: z.number().optional(),
  upperSchool: z.number().optional(),
} as const;

const qualificationSchema = z
  .object({
    ...qualificationFields,
    total: z.number(),
  })
  .catchall(z.number());
const qualificationBucketsSchema = z
  .object(qualificationFields)
  .catchall(z.number());

const occupationFields = {
  fullTimeStudents: z.number(),
  intermediate: z.number(),
  managerialAdministrativeAndProfessional: z.number(),
  neverWorkedAndLongTermUnemployed: z.number(),
  routineAndManual: z.number(),
} as const;

const occupationSchema = z
  .object({
    ...occupationFields,
    total: z.number(),
  })
  .catchall(z.number());
const occupationBucketsSchema = z.object(occupationFields).catchall(z.number());

const incomeSchema = z.looseObject({
  totalAnnualIncome: z.number(),
  totalAnnualIncomeBucket: z.number().optional(),
});

const deprivationSchema = z
  .object({
    accessDecile: z.number().optional(),
    accessToServicesDecile: z.number().optional(),
    adultSkillsSubdomainDecile: z.number().optional(),
    barriersToHousingAndServicesDecile: z.number().optional(),
    childrenAndYoungPeopleSubdomainDecile: z.number().optional(),
    communitySafetyDecile: z.number().optional(),
    crimeDecile: z.number().optional(),
    educationDecile: z.number().optional(),
    educationSkillsAndTrainingDecile: z.number().optional(),
    employmentDecile: z.number().optional(),
    geographicalBarriersSubdomainDecile: z.number().optional(),
    healthDecile: z.number().optional(),
    healthDeprivationAndDisabilityDecile: z.number().optional(),
    housingDecile: z.number().optional(),
    imdDecile: z.number().optional(),
    incomeDecile: z.number().optional(),
    incomeDeprivationAffectingChildrenIndexDecile: z.number().optional(),
    incomeDeprivationAffectingOlderPeopleDecile: z.number().optional(),
    indoorsSubdomainDecile: z.number().optional(),
    livingEnvironmentDecile: z.number().optional(),
    outdoorsSubdomainDecile: z.number().optional(),
    physicalEnvironmentDecile: z.number().optional(),
    simdDecile: z.number().optional(),
    widerBarriersSubdomainDecile: z.number().optional(),
    wimdDecile: z.number().optional(),
  })
  .catchall(z.number());

const pollutantSchema = z.looseObject({
  limit: z.number(),
  value: z.number(),
});

const pollutantsSchema = z.looseObject({
  NO2: pollutantSchema.optional(),
  PM10: pollutantSchema.optional(),
  PM10d: pollutantSchema.optional(),
  PM25: pollutantSchema.optional(),
});

const floodSourceSchema = z.looseObject({
  band: z.number(),
  distance: z.number(),
  closestPoint: pointSchema,
  insideShadedArea: z.boolean().optional(),
});

const floodingSchema = z
  .object({
    fc: floodSourceSchema.optional(),
    fr: floodSourceSchema.optional(),
    frs: floodSourceSchema.optional(),
    fs: floodSourceSchema.optional(),
    fsw: floodSourceSchema.optional(),
  })
  .catchall(floodSourceSchema);

const stationSchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  mode: z.string(),
  latitude: z.number(),
  longitude: z.number(),
  distance: z.number(),
  geoZone: nullableString,
  lines: z.record(z.string(), z.array(z.string())),
});

const ptalSchema = z.looseObject({
  lower: z.number(),
  ptal: z.string(),
  upper: z.number(),
});

const stationsSchema = z.record(z.string(), z.array(stationSchema));

const amenityItemSchema = z.looseObject({
  distance: z.number(),
  id: z.number(),
  inRadius: z.boolean(),
  name: z.string(),
  type: z.string(),
});

const overviewAmenitiesSchema = z.looseObject({
  conveniencesInRadiusCount: z.number(),
  items: z.array(amenityItemSchema),
  supermarketsInRadiusCount: z.number(),
});

const schoolSummarySchema = z.looseObject({
  urn: z.number(),
  name: z.string(),
  distance: z.number(),
  isPrimary: z.boolean().optional(),
  isSecondary: z.boolean().optional(),
  ofstedRating: nullableNumber,
  schoolType: z.string(),
});

const reviewRatingSchema = z.looseObject({
  aesthetics: nullableNumber,
  community: nullableNumber,
  greenSpaces: nullableNumber,
  highStreet: nullableNumber,
  prosperity: nullableNumber,
  safety: nullableNumber,
  schools: nullableNumber,
  transport: nullableNumber,
});

const reviewSchema = z.looseObject({
  id: z.string(),
  created: z.string(),
  comments: z.number(),
  upvotes: z.number(),
  downvotes: z.number(),
  distance: z.number(),
  geography: z.looseObject({
    address: z.string(),
    ladId: z.string(),
    latitude: z.number(),
    longitude: z.number(),
    postcodenormalised: z.string(),
    wardId: z.string(),
  }),
  metadata: z.looseObject({
    moderation: z.looseObject({
      moderationResult: z.string(),
      moderationTime: z.number(),
      moderatorId: nullableString,
    }),
  }),
  reviewer: z.looseObject({
    displayName: z.string(),
    id: z.string(),
  }),
  analysis: z.looseObject({
    facts: z.array(
      z.looseObject({
        fact: z.string(),
        sentiment: z.string(),
      }),
    ),
  }),
  content: z.looseObject({
    averageRating: z.number(),
    rating: reviewRatingSchema,
    aspects: z.looseObject({
      diversity: z.string(),
      housing: nullableString,
      lifestyle: z.array(z.string()),
    }),
    description: z.looseObject({
      description: z.string(),
      title: z.string(),
      wish: z.string(),
    }),
    reviewerDetails: z.looseObject({
      age: z.string().optional(),
      livingArrangements: z.string().optional(),
      status: z.string().optional(),
    }),
  }),
});

const reviewsSchema = z.looseObject({
  aspects: z.array(z.string()),
  count: z.number(),
  geography: z.looseObject({
    latitude: z.number(),
    longitude: z.number(),
  }),
  rating: reviewRatingSchema,
  reviews: z.array(reviewSchema),
  score: nullableNumber,
});

export const overviewSchema = z.looseObject({
  geography: z.looseObject({
    latitude: z.number(),
    longitude: z.number(),
    easting: z.number(),
    northing: z.number(),
  }),
  householdIncome: z
    .looseObject({
      bucket: z.number(),
      hasNearbyLowIncomeAreas: z.boolean(),
    })
    .nullable(),
  deprivation: z
    .looseObject({
      decile: z.number(),
      largerAreaWithSignificantDeprivation: nullableString,
    })
    .nullable(),
  crime: z.looseObject({ bucket: nullableNumber }).nullable(),
  religionOa: religionSchema,
  religionRegion: religionSchema,
  ethnicGroupOa: ethnicGroupSchema,
  ethnicGroupRegion: ethnicGroupSchema,
  ageBandOa: ageBandSchema,
  ageBandRegion: ageBandSchema,
  householdTypeOa: householdTypeSchema,
  householdTypeRegion: householdTypeSchema,
  tenure: z.looseObject({
    bordersAreaWithHigherThanAverageSocialHousing: z.boolean(),
    isSocialRentedHigherThanAverage: z.boolean(),
    oa: z.looseObject({
      owned: z.number(),
      privateRented: z.number(),
      socialRented: z.number(),
      total: z.number(),
    }),
    region: z.looseObject({
      owned: z.number(),
      privateRented: z.number(),
      socialRented: z.number(),
      total: z.number(),
    }),
  }),
  professionalOccupation: z.looseObject({
    bucket: z.number(),
    total: z.number(),
    value: z.number(),
  }),
  residentsWithDegrees: z.looseObject({
    bucket: z.number(),
    total: z.number(),
    value: z.number(),
  }),
  noise: z.looseObject({ hasIssues: z.boolean() }),
  flooding: z.looseObject({ band: nullableNumber }),
  transport: z.looseObject({
    ptal: ptalSchema.nullable(),
    stations: stationsSchema,
  }),
  amenities: overviewAmenitiesSchema,
  schools: z
    .looseObject({
      items: z.array(schoolSummarySchema),
    })
    .nullable(),
  classification: z
    .looseObject({
      groupCode: z.string(),
      groupDescription: z.string(),
      groupName: z.string(),
      supergroupCode: z.string(),
      supergroupDescription: z.string(),
      supergroupDetails: z.string(),
      supergroupName: z.string(),
    })
    .nullable(),
  environment: z.looseObject({ pollutants: pollutantsSchema }),
  reviews: reviewsSchema,
});

export const affluenceSchema = z.looseObject({
  householdIncomeMsoa: incomeSchema.optional(),
  householdIncomeLad: incomeSchema.optional(),
  householdIncomeRegion: incomeSchema.nullable().optional(),
  qualificationOa: qualificationSchema,
  qualificationOaBuckets: qualificationBucketsSchema,
  qualificationLad: qualificationSchema,
  qualificationLadBuckets: qualificationBucketsSchema,
  qualificationRegion: qualificationSchema,
  qualificationRegionBuckets: qualificationBucketsSchema.optional(),
  occupationOa: occupationSchema,
  occupationOaBuckets: occupationBucketsSchema,
  occupationLad: occupationSchema,
  occupationLadBuckets: occupationBucketsSchema,
  occupationRegion: occupationSchema,
  occupationRegionBuckets: occupationBucketsSchema.optional(),
  deprivationLsoa: deprivationSchema.nullable(),
});

function alignedParallelArrays(
  data: Record<string, unknown>,
  context: z.RefinementCtx,
): void {
  const lengths = Object.values(data)
    .filter(Array.isArray)
    .map((value) => value.length);
  if (new Set(lengths).size > 1) {
    context.addIssue({
      code: "custom",
      message: "response contains misaligned parallel arrays",
    });
  }
}

const parallelPlaceFields = {
  latitude: z.array(z.number()),
  longitude: z.array(z.number()),
  distance: z.array(z.number()),
  address: z.array(z.string()),
  postcode: z.array(z.string()),
} as const;

const fhrDataSchema = z
  .looseObject({
    ...parallelPlaceFields,
    fhrsId: z.array(z.number()),
    businessTypeId: z.array(z.number()),
    businessName: z.array(z.string()),
  })
  .superRefine(alignedParallelArrays);

const organisationDataSchema = z
  .looseObject({
    ...parallelPlaceFields,
    organisationId: z.array(z.number()),
    organisationName: z.array(z.string()),
    email: z.array(nullableString),
    phone: z.array(nullableString),
    website: z.array(nullableString),
  })
  .superRefine(alignedParallelArrays);

export const amenitiesSchema = z.looseObject({
  fhrData: fhrDataSchema,
  fhrTimestamp: z.string(),
  gpData: organisationDataSchema,
  gpTimestamp: z.string(),
  pharmacyData: organisationDataSchema,
  pharmacyTimestamp: z.string(),
});

export const demographicsSchema = z.looseObject({
  ethnicGroupOa: ethnicGroupSchema,
  ethnicGroupLad: ethnicGroupSchema,
  ethnicGroupRegion: ethnicGroupSchema,
  religionOa: religionSchema,
  religionLad: religionSchema,
  religionRegion: religionSchema,
  ageBandOa: ageBandSchema,
  ageBandLad: ageBandSchema,
  ageBandRegion: ageBandSchema,
  householdTypeOa: householdTypeSchema,
  householdTypeLad: householdTypeSchema,
  householdTypeRegion: householdTypeSchema,
});

export const environmentSchema = z.looseObject({
  pollutants: pollutantsSchema,
  flooding: floodingSchema.nullable(),
});

const noiseSourceSchema = z.looseObject({
  distance: z.number(),
  noiseClass: z.string(),
});

const namedPlaceSchema = z.looseObject({
  distance: z.number(),
  latitude: z.number(),
  longitude: z.number(),
  name: z.string(),
});

export const noiseSchema = z.looseObject({
  road: noiseSourceSchema,
  rail: noiseSourceSchema,
  aircraft: z.looseObject({
    airport: z.string(),
    closestPoint: pointSchema,
    distance: z.number(),
    name: z.string(),
    noiseClass: z.string(),
  }),
  pubsBarsClubs: z
    .array(
      namedPlaceSchema.extend({
        openingHours: nullableString,
      }),
    )
    .nullable(),
  fireStations: z.array(namedPlaceSchema).nullable(),
  hospitals: z.array(namedPlaceSchema).nullable(),
  ambulances: z.array(namedPlaceSchema).nullable(),
  churches: z
    .array(
      z.looseObject({
        distance: z.number(),
        id: z.number(),
        latitude: z.number(),
        longitude: z.number(),
      }),
    )
    .nullable(),
});

export const transportSchema = z.looseObject({
  postcodenormalised: z.string(),
  stations: stationsSchema,
  ptal: ptalSchema.nullable(),
  zone: z.number().nullable(),
});

const schoolSchema = schoolSummarySchema.extend({
  latitude: z.number(),
  longitude: z.number(),
  isPost16: z.boolean(),
  isPrimary: z.boolean(),
  isSecondary: z.boolean(),
  slug: z.string(),
});

export const schoolsSchema = z.looseObject({
  schools: z.array(schoolSchema),
  uploadedDate: z.string(),
});

export const sectionSchemas = {
  overview: overviewSchema,
  affluence: affluenceSchema,
  amenities: amenitiesSchema,
  demographics: demographicsSchema,
  environment: environmentSchema,
  noise: noiseSchema,
  transport: transportSchema,
  schools: schoolsSchema,
} as const;

export interface SectionDataMap {
  overview: z.output<typeof overviewSchema>;
  affluence: z.output<typeof affluenceSchema>;
  amenities: z.output<typeof amenitiesSchema>;
  demographics: z.output<typeof demographicsSchema>;
  environment: z.output<typeof environmentSchema>;
  noise: z.output<typeof noiseSchema>;
  transport: z.output<typeof transportSchema>;
  schools: z.output<typeof schoolsSchema>;
}

export type Section = keyof SectionDataMap;
export type SectionData<Name extends Section> = SectionDataMap[Name];

/** Preserve the key/schema correlation that TypeScript loses on generic lookup. */
export function schemaForSection<Name extends Section>(
  name: Name,
): z.ZodType<SectionData<Name>> {
  return sectionSchemas[name] as unknown as z.ZodType<SectionData<Name>>;
}

const geographyRecordSchema = z.looseObject({
  type: z.string(),
  id: z.string(),
  name: z.string(),
  postcodeNormalised: z.string(),
  latitude: z.number(),
  longitude: z.number(),
  termination: nullableString,
  countryCode: z.string(),
  countryId: z.string(),
  countryName: z.string(),
  countyCode: z.string(),
  countyName: z.string(),
  dependentLocality: nullableString,
  doubleDependentLocality: nullableString,
  geomId: z.number(),
  introduction: z.string(),
  ladCode: z.string(),
  ladId: z.string(),
  ladName: z.string(),
  locality: nullableString,
  oaStreetCnt: z.number(),
  oaStreetId: z.number(),
  postTown: nullableString,
  regionCode: z.string(),
  regionId: z.string(),
  regionName: z.string(),
  street: nullableString,
  thoroughfare: nullableString,
  townName: nullableString,
  wardCode: z.string(),
  wardId: z.string(),
  wardName: z.string(),
});

export const geographySchema = geographyRecordSchema.extend({
  nearby: z.array(geographyRecordSchema),
});

export type GeographyData = z.output<typeof geographySchema>;

export const autosuggestSchema = z.array(
  z.looseObject({
    type: z.enum(["postcode", "station", "ward", "lad", "region"]),
    id: z.string(),
    showForm: z.string(),
  }),
);

export type AutosuggestData = z.output<typeof autosuggestSchema>;

const crimeAreaSchema = z
  .looseObject({
    totalRate: z.number(),
    totalBucket: z.number(),
    rates: z.array(z.number()),
    buckets: z.array(z.number()),
    ratePositionsByBucket: z.array(z.number()),
  })
  .superRefine((data, context) => {
    const lengths = [
      data.rates.length,
      data.buckets.length,
      data.ratePositionsByBucket.length,
    ];
    if (new Set(lengths).size !== 1) {
      context.addIssue({
        code: "custom",
        message: "crime area response contains misaligned rate arrays",
      });
    }
  });

const crimePerYearSchema = z
  .looseObject({
    years: z.array(z.number()),
    region: z.array(z.number()),
    lad: z.array(z.number()),
    lsoa: z.array(z.number()),
  })
  .superRefine((data, context) => {
    const lengths = [
      data.years.length,
      data.region.length,
      data.lad.length,
      data.lsoa.length,
    ];
    if (new Set(lengths).size !== 1) {
      context.addIssue({
        code: "custom",
        message: "annual crime response contains misaligned year arrays",
      });
    }
  });

export const crimeSchema = z
  .looseObject({
    crimePerYear: crimePerYearSchema.nullable(),
    crimeLsoa: crimeAreaSchema.nullable(),
    crimeLad: crimeAreaSchema.nullable(),
    updated: z.string(),
  })
  .superRefine((data, context) => {
    const nullStates = [data.crimePerYear, data.crimeLsoa, data.crimeLad].map(
      (value) => value === null,
    );
    if (new Set(nullStates).size !== 1) {
      context.addIssue({
        code: "custom",
        message: "crime response mixes available and unavailable area data",
      });
    }
  });

export type CrimeData = z.output<typeof crimeSchema>;

export const nearbyCrimeSchema = z
  .looseObject({
    latitude: z.array(z.number()),
    longitude: z.array(z.number()),
    location: z.array(z.string()),
    crimeType: z.array(z.array(z.number())),
    crimeCount: z.array(z.array(z.number())),
  })
  .superRefine((data, context) => {
    const lengths = [
      data.latitude.length,
      data.longitude.length,
      data.location.length,
      data.crimeType.length,
      data.crimeCount.length,
    ];
    if (new Set(lengths).size !== 1) {
      context.addIssue({
        code: "custom",
        message: "nearby crime response contains misaligned parallel arrays",
      });
    }
    for (let index = 0; index < data.crimeType.length; index++) {
      if (data.crimeType[index]?.length !== data.crimeCount[index]?.length) {
        context.addIssue({
          code: "custom",
          message: `nearby crime response contains misaligned counts at row ${index}`,
        });
      }
    }
  });

export type NearbyCrimeData = z.output<typeof nearbyCrimeSchema>;
