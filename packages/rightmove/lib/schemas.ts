import { z } from "zod";

const isoDateTime = z.iso.datetime({ offset: true });
const webUrl = z.httpUrl();

const numericString = z.string().regex(/^\d+$/);

// Location typeahead (los.rightmove.co.uk/typeahead)

export const locationMatchSchema = z
  .object({
    id: numericString,
    type: z.string().regex(/^[A-Z_]+$/),
    displayName: z.string().min(1),
  })
  .transform((match) => ({
    ...match,
    locationIdentifier: `${match.type}^${match.id}`,
    specifier: `${match.type.toLowerCase()}:${match.id}`,
  }));

export const typeaheadResponseSchema = z.object({
  matches: z.array(locationMatchSchema),
});

export type LocationMatch = z.output<typeof locationMatchSchema>;

// Listing search (www.rightmove.co.uk/api/property-search/listing/search)

const coordinatesSchema = z.object({
  latitude: z.number().gte(-90).lte(90),
  longitude: z.number().gte(-180).lte(180),
});

const roomCount = z.number().int().nonnegative();

export const listingSummarySchema = z.object({
  id: z.number().int().positive(),
  bedrooms: roomCount.nullish(),
  bathrooms: roomCount.nullish(),
  summary: z.string().nullish(),
  displayAddress: z.string(),
  propertySubType: z.string().nullish(),
  propertyTypeFullDescription: z.string().nullish(),
  price: z
    .object({
      amount: z.number().nonnegative(),
      currencyCode: z.string().length(3),
      frequency: z.string().nullish(),
    })
    .nullish(),
  location: coordinatesSchema.nullish(),
  firstVisibleDate: isoDateTime.nullish(),
  listingUpdate: z
    .object({
      listingUpdateReason: z.string().nullish(),
      listingUpdateDate: isoDateTime.nullish(),
    })
    .nullish(),
  propertyUrl: z.string().startsWith("/properties/"),
  // not just BUY/RENT: a residential search can surface COMMERCIAL_BUY too
  channel: z.string().regex(/^[A-Z_]+$/),
  transactionType: z.string().nullish(),
  displayStatus: z.string().nullish(),
  formattedBranchName: z.string().nullish(),
  customer: z
    .object({
      branchDisplayName: z.string().nullish(),
      brandTradingName: z.string().nullish(),
    })
    .nullish(),
  addedOrReduced: z.string().nullish(),
});

export const searchResponseSchema = z.object({
  resultCount: z
    .string()
    .regex(/^[\d,]+$/)
    .transform((count) => Number(count.replace(/,/g, "")))
    .pipe(z.number().int().nonnegative()),
  properties: z.array(listingSummarySchema),
  // A tight polygon plus a few filters routinely matches nothing, and that
  // answer arrives as total 0 on page 0 with no properties: the ordinary
  // outcome, not a shape to reject.
  pagination: z.object({
    total: z.number().int().nonnegative(),
    page: z.coerce.number().int().nonnegative().optional(),
    next: z.coerce.number().int().nonnegative().optional(),
  }),
});

export type ListingSummary = z.output<typeof listingSummarySchema>;
export type SearchResponse = z.output<typeof searchResponseSchema>;

// Property details (window.__PAGE_MODEL on www.rightmove.co.uk/properties/:id)

export const propertyDetailsSchema = z.object({
  id: numericString,
  status: z.object({ published: z.boolean(), archived: z.boolean() }).nullish(),
  channel: z
    .string()
    .regex(/^[A-Z_]+$/)
    .nullish(),
  transactionType: z.string().nullish(),
  bedrooms: roomCount.nullish(),
  bathrooms: roomCount.nullish(),
  propertySubType: z.string().nullish(),
  prices: z
    .object({
      primaryPrice: z.string().nullish(),
      secondaryPrice: z.string().nullish(),
      displayPriceQualifier: z.string().nullish(),
    })
    .nullish(),
  address: z
    .object({
      displayAddress: z.string().nullish(),
      countryCode: z.string().length(2).nullish(),
      ukCountry: z.string().nullish(),
      outcode: z
        .string()
        .regex(/^[A-Z]{1,2}\d[A-Z\d]?$/)
        .nullish(),
      incode: z
        .string()
        .regex(/^\d[A-Z]{2}$/)
        .nullish(),
    })
    .nullish(),
  keyFeatures: z.array(z.string()).nullish(),
  text: z
    .object({
      description: z.string().nullish(),
      shortDescription: z.string().nullish(),
      pageTitle: z.string().nullish(),
    })
    .nullish(),
  location: coordinatesSchema.nullish(),
  nearestStations: z
    .array(
      z.object({
        name: z.string().min(1),
        types: z.array(z.string()),
        distance: z.number().nonnegative().nullish(),
        unit: z.string().nullish(),
      }),
    )
    .nullish(),
  tenure: z
    .object({
      tenureType: z.string().nullish(),
      yearsRemainingOnLease: z.number().int().nonnegative().nullish(),
      message: z.string().nullish(),
    })
    .nullish(),
  customer: z
    .object({
      branchDisplayName: z.string().nullish(),
      companyName: z.string().nullish(),
      displayAddress: z.string().nullish(),
    })
    .nullish(),
  listingHistory: z
    .object({ listingUpdateReason: z.string().nullish() })
    .nullish(),
  // Only present when signed in; "" once a note has been removed.
  propertyNote: z.string().nullish(),
  images: z
    .array(
      z.object({
        url: webUrl.nullish(),
        caption: z.string().nullish(),
      }),
    )
    .nullish(),
  floorplans: z.array(z.object({ url: webUrl.nullish() })).nullish(),
  sizings: z
    .array(
      z.object({
        unit: z.string().nullish(),
        minimumSize: z.number().nonnegative().nullish(),
        maximumSize: z.number().nonnegative().nullish(),
      }),
    )
    .nullish(),
});

export const propertyPageModelSchema = z.object({
  propertyData: propertyDetailsSchema,
});

// Private per-listing notes (www.rightmove.co.uk/properties/api/user/note)

export const propertyNoteResponseSchema = z.object({
  propertyNote: z.string(),
});

export type PropertyDetails = z.output<typeof propertyDetailsSchema>;

// Saved search perimeters (www.rightmove.co.uk/api/property-search/map)

export const drawnAreaSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1),
  polygons: z.array(z.string().min(1)).min(1),
  updateTimestamp: z.number().int().positive(),
});

export const drawnAreasResponseSchema = z.object({
  response: z.object({ drawnAreas: z.array(drawnAreaSchema) }),
});

export const saveDrawnAreaResponseSchema = z.object({
  drawnAreaId: z.number().int().positive(),
});

export type DrawnArea = z.output<typeof drawnAreaSchema>;
