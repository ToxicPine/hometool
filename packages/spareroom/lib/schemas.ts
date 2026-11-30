import { z } from "zod";

// SpareRoom's payloads mix numbers, numeric strings and Y/N flags, and the
// field set shifts between ad types and even between listings, so records
// are read loosely: the fields commands rely on are typed, everything else
// rides along unchanged.

// Coercing, because the same field arrives as "875" from one endpoint and
// 875 from another.
const numericString = z.coerce.string().regex(/^-?\d+(\.\d+)?$/);

export const adTypes = ["offered", "wanted", "buddyup"] as const;
export type AdType = (typeof adTypes)[number];

// Location autocompleter (www.spareroom.co.uk/autocompleter.pl)

export const locationMatchSchema = z.looseObject({
  search_string: z.string().min(1),
  display_name: z.string().min(1),
  location_type: z.string().min(1),
  gs_ids: z.array(z.number()).optional(),
});

export const autocompleterResponseSchema = z.object({
  list: z.array(locationMatchSchema),
});

export type LocationMatch = z.output<typeof locationMatchSchema>;

// Listing search (iphoneapp.spareroom.co.uk/flatshares and /flatmates)

export const listingSummarySchema = z.looseObject({
  advert_id: numericString,
  ad_type: z.string().optional(),
  ad_title: z.string().optional(),
  ad_text_255: z.string().optional(),
  // Wanted ads describe people, who carry areas rather than coordinates.
  // Absent coordinates arrive as a missing key or an explicit null; both
  // must read as "no coordinates", not fail the whole page.
  latitude: numericString.nullish().transform((value) => value ?? undefined),
  longitude: numericString.nullish().transform((value) => value ?? undefined),
  postcode: z.string().optional(),
  neighbourhood_name: z.string().optional(),
  min_rent: numericString.optional(),
  max_rent: numericString.optional(),
  per: z.string().optional(),
  accom_type: z.string().optional(),
  property_type: z.string().optional(),
  available_from: z.iso.date().optional(),
  advertiser_id: numericString.optional(),
  advertiser_name: z.string().optional(),
  advertiser_type: z.string().optional(),
  status: z.string().optional(),
});

export type ListingSummary = z.output<typeof listingSummarySchema>;

// An empty answer (a shortlist with nothing on it, a search matching
// nothing) omits results and the pagination fields rather than zeroing
// them, so all three fall back instead of failing the parse.
const searchLocationSchema = z.looseObject({
  latitude: numericString.optional(),
  longitude: numericString.optional(),
  latitude_delta: numericString.optional(),
  longitude_delta: numericString.optional(),
  gs_ids: z
    .array(
      z.looseObject({
        gs_id: numericString.optional(),
        gs_name: z.string().min(1),
      }),
    )
    .default([]),
});

export const searchResponseSchema = z.looseObject({
  success: z.literal(1),
  count: z.coerce.number().int().nonnegative().default(0),
  pages: z.coerce.number().int().nonnegative().default(0),
  page: z.coerce.number().int().positive().default(1),
  results: z.array(listingSummarySchema).default([]),
  location_info: searchLocationSchema.optional(),
  search_id: z.coerce.string().optional(),
});

export type SearchResponse = z.output<typeof searchResponseSchema>;

// Advert details (www.spareroom.co.uk/flatshare/flatshare_detail.pl)

export const advertDetailSchema = z.looseObject({
  advert_id: numericString,
  ad_type: z.string().optional(),
  ad_title: z.string().optional(),
  ad_text: z.string().optional(),
  latitude: numericString.optional(),
  longitude: numericString.optional(),
  postcode: z.string().optional(),
  min_rent: numericString.optional(),
  per: z.string().optional(),
  advertiser_id: numericString.optional(),
  advertiser_name: z.string().optional(),
  // present once you have messaged this advertiser
  thread_id: z.coerce.string().nullish(),
});

export const advertDetailResponseSchema = z.object({
  success: z.literal(1),
  advert_summary: advertDetailSchema,
});

// Saved searches (www.spareroom.co.uk/flatshare/savesearch.pl)

const ynFlag = z.enum(["Y", "N"]);

export const savedSearchSchema = z.looseObject({
  search_id: numericString,
  search_name: z.string().min(1),
  search_type: z.enum(adTypes),
  where: z.string().optional(),
  daily_email_alerts_activated: ynFlag.optional(),
  instant_email_alerts_activated: ynFlag.optional(),
});

// A type with nothing saved answers with no saved_searches key at all.
export const savedSearchesResponseSchema = z.looseObject({
  saved_searches: z.array(savedSearchSchema).default([]),
  count: z.coerce.number().int().nonnegative().optional(),
});

export type SavedSearch = z.output<typeof savedSearchSchema>;

// Shortlist mutations (www.spareroom.co.uk/flatshare/shortlist.pl)

export const shortlistMutationResponseSchema = z.looseObject({
  success: z.literal(1),
});

// Message threads (www.spareroom.co.uk/flatshare/mythreads_beta.pl)

export const threadSummarySchema = z.looseObject({
  thread_id: z.string().min(1),
  advert_id: numericString.optional(),
  ad_type: z.string().optional(),
  subject: z.string().optional(),
  snippet_long: z.string().optional(),
  direction: z.string().optional(),
  conversation_with_first_name: z.string().optional(),
  date_sent_iso: z.iso.datetime({ offset: true }).optional(),
  new_messages: numericString.optional(),
  most_recent_message_id: numericString.nullish(),
});

export type ThreadSummary = z.output<typeof threadSummarySchema>;

// A folder with nothing in it omits the threads array (and may omit the
// count with it).
export const threadsResponseSchema = z.looseObject({
  success: z.literal(1),
  thread_count_total: z.coerce.number().int().nonnegative().default(0),
  threads: z.array(threadSummarySchema).default([]),
});

export const threadMessageSchema = z.looseObject({
  message_id: numericString.optional(),
  advert_id: numericString.optional(),
  direction: z.enum(["in", "out"]).optional(),
  message_plaintext: z.string().optional(),
  date_sent_iso: z.iso.datetime({ offset: true }).optional(),
  delivery_status: z.string().optional(),
  user_id_from: numericString.optional(),
  user_id_to: numericString.optional(),
  last_message_in_thread: z.coerce.number().optional(),
});

export type ThreadMessage = z.output<typeof threadMessageSchema>;

export const threadDetailResponseSchema = z.looseObject({
  success: z.literal(1),
  conversation: z.array(threadMessageSchema).default([]),
  conversation_with_first_name: z.string().optional(),
  conversation_with_last_name: z.string().optional(),
  ad_type: z.string().optional(),
});

export type ThreadDetail = z.output<typeof threadDetailResponseSchema>;
