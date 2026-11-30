import type {
  CrimeData,
  NearbyCrimeData,
  SectionDataMap,
} from "../lib/schemas.ts";

const ageBand = {
  aged19AndUnder: 0,
  aged20to39: 0,
  aged40to59: 0,
  aged60to79: 0,
  aged80andOver: 0,
  total: 0,
};
const populationBreakdown = { total: 0 };
const qualification = { noQualifications: 0, total: 0 };
const qualificationBuckets = { noQualifications: 0 };
const occupationFields = {
  fullTimeStudents: 0,
  intermediate: 0,
  managerialAdministrativeAndProfessional: 0,
  neverWorkedAndLongTermUnemployed: 0,
  routineAndManual: 0,
};
const occupation = { ...occupationFields, total: 0 };

const emptyParallelPlace = {
  latitude: [],
  longitude: [],
  distance: [],
  address: [],
  postcode: [],
};

const emptyOrganisation = {
  ...emptyParallelPlace,
  organisationId: [],
  organisationName: [],
  email: [],
  phone: [],
  website: [],
};

const emptyReviewRating = {
  aesthetics: null,
  community: null,
  greenSpaces: null,
  highStreet: null,
  prosperity: null,
  safety: null,
  schools: null,
  transport: null,
};

export const sectionFixtures: SectionDataMap = {
  overview: {
    geography: {
      latitude: 51.49,
      longitude: -0.24,
      easting: 522070,
      northing: 178926,
    },
    householdIncome: { bucket: 5, hasNearbyLowIncomeAreas: false },
    deprivation: {
      decile: 7,
      largerAreaWithSignificantDeprivation: null,
    },
    crime: { bucket: null },
    religionOa: populationBreakdown,
    religionRegion: populationBreakdown,
    ethnicGroupOa: populationBreakdown,
    ethnicGroupRegion: populationBreakdown,
    ageBandOa: ageBand,
    ageBandRegion: ageBand,
    householdTypeOa: populationBreakdown,
    householdTypeRegion: populationBreakdown,
    tenure: {
      bordersAreaWithHigherThanAverageSocialHousing: false,
      isSocialRentedHigherThanAverage: false,
      oa: { owned: 0, privateRented: 0, socialRented: 0, total: 0 },
      region: { owned: 0, privateRented: 0, socialRented: 0, total: 0 },
    },
    professionalOccupation: { bucket: 0, total: 0, value: 0 },
    residentsWithDegrees: { bucket: 0, total: 0, value: 0 },
    noise: { hasIssues: false },
    flooding: { band: null },
    transport: { ptal: null, stations: {} },
    amenities: {
      conveniencesInRadiusCount: 0,
      items: [],
      supermarketsInRadiusCount: 0,
    },
    schools: { items: [] },
    classification: null,
    environment: { pollutants: {} },
    reviews: {
      aspects: [],
      count: 0,
      geography: { latitude: 51.49, longitude: -0.24 },
      rating: emptyReviewRating,
      reviews: [],
      score: null,
    },
  },
  affluence: {
    qualificationOa: qualification,
    qualificationOaBuckets: qualificationBuckets,
    qualificationLad: qualification,
    qualificationLadBuckets: qualificationBuckets,
    qualificationRegion: qualification,
    occupationOa: occupation,
    occupationOaBuckets: occupationFields,
    occupationLad: occupation,
    occupationLadBuckets: occupationFields,
    occupationRegion: occupation,
    deprivationLsoa: { imdDecile: 1 },
  },
  amenities: {
    fhrData: {
      ...emptyParallelPlace,
      fhrsId: [],
      businessTypeId: [],
      businessName: [],
    },
    fhrTimestamp: "2026-01-01",
    gpData: emptyOrganisation,
    gpTimestamp: "2026-01-01",
    pharmacyData: emptyOrganisation,
    pharmacyTimestamp: "2026-01-01",
  },
  demographics: {
    ethnicGroupOa: populationBreakdown,
    ethnicGroupLad: populationBreakdown,
    ethnicGroupRegion: populationBreakdown,
    religionOa: populationBreakdown,
    religionLad: populationBreakdown,
    religionRegion: populationBreakdown,
    ageBandOa: ageBand,
    ageBandLad: ageBand,
    ageBandRegion: ageBand,
    householdTypeOa: populationBreakdown,
    householdTypeLad: populationBreakdown,
    householdTypeRegion: populationBreakdown,
  },
  environment: { pollutants: {}, flooding: null },
  noise: {
    road: { distance: 0, noiseClass: "55.0-59.9" },
    rail: { distance: 100, noiseClass: "55.0-59.9" },
    aircraft: {
      airport: "LHR",
      closestPoint: [-0.45, 51.47],
      distance: 1000,
      name: "Heathrow",
      noiseClass: "<54.0",
    },
    pubsBarsClubs: null,
    fireStations: null,
    hospitals: null,
    ambulances: [],
    churches: null,
  },
  transport: {
    postcodenormalised: "W60WW  ",
    stations: {},
    ptal: null,
    zone: null,
  },
  schools: { schools: [], uploadedDate: "2026-01-01" },
};

const emptyCrimeArea = {
  totalRate: 0,
  totalBucket: 0,
  rates: [],
  buckets: [],
  ratePositionsByBucket: [],
};

export const crimeFixture: CrimeData = {
  crimePerYear: { years: [], region: [], lad: [], lsoa: [] },
  crimeLsoa: emptyCrimeArea,
  crimeLad: emptyCrimeArea,
  updated: "2026-01-01",
};

export const unavailableCrimeFixture: CrimeData = {
  crimePerYear: null,
  crimeLsoa: null,
  crimeLad: null,
  updated: "2026-01-01",
};

export const nearbyCrimeFixture: NearbyCrimeData = {
  latitude: [],
  longitude: [],
  location: [],
  crimeType: [],
  crimeCount: [],
};
