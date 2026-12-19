import { z } from 'zod';
import { areaSchema, assessedPlaceSchema, clockSchema, localDateSchema, placeQuerySchema, sourceLinkSchema, zoneSchema } from './places.js';
import { recordId } from './saved.js';

export const chatVenueSearchSchema = placeQuerySchema.safeExtend({ date: localDateSchema, start: clockSchema });
export const chatVenueIntentSchema = z.strictObject({ ...placeQuerySchema.shape,
  date: localDateSchema.nullable().default(null), start: clockSchema.nullable().default(null),
  end: clockSchema.nullable().default(null), timeZone: zoneSchema.nullable().default(null),
  category: placeQuerySchema.shape.category.default('any'), radiusKm: placeQuerySchema.shape.radiusKm.default(8),
}).refine(v=>!v.start || !v.end || v.end > v.start);
export const chatTravelModeSchema=z.enum(['drive','walk','bicycle']);
export const chatRouteInputSchema = z.strictObject({ zip: z.string().regex(/^\d{5}$/), shareMinutes: z.boolean(),mode:chatTravelModeSchema.optional() });
export const chatVenueIdSchema = z.string().min(1).max(300);

const commonsPage = sourceLinkSchema.refine(value => {
  const url = new URL(value);
  return url.origin === 'https://commons.wikimedia.org' && url.pathname.startsWith('/wiki/File:') && !url.search && !url.hash;
});
export const venuePhotoSchema = z.strictObject({
  image: sourceLinkSchema.refine(value => {
    const url = new URL(value);
    return url.origin === 'https://upload.wikimedia.org' && url.pathname.startsWith('/wikipedia/commons/') &&
      /\.(jpe?g|png|webp)$/i.test(url.pathname) && !url.search && !url.hash;
  }),
  source: commonsPage,
  credit: z.string().trim().min(1).max(180),
  license: z.enum(['CC BY 4.0', 'CC BY-SA 4.0', 'CC BY-SA 3.0', 'CC0 1.0']),
}).refine(photo => {
  const filename = (path: string) => decodeURIComponent(path).replaceAll(' ', '_');
  try {
    return filename(new URL(photo.image).pathname.split('/').at(-1) ?? '') ===
      filename(new URL(photo.source).pathname.slice('/wiki/File:'.length));
  } catch { return false; }
}, {path: ['source'], message: 'The file page must reference the displayed image.'});
export type VenuePhoto = z.infer<typeof venuePhotoSchema>;
const venueOption = assessedPlaceSchema.extend({
  alternativeTo: z.string().min(1).max(80).optional(),
  activityLabel: z.string().min(1).max(80).optional(),
  activitySource: sourceLinkSchema.optional(),
  photo: venuePhotoSchema.optional(),
  priceSource: sourceLinkSchema.optional(),
  visitor: z.strictObject({address:z.string().max(300),url:sourceLinkSchema,checkedOn:localDateSchema}).optional(),
  postedHours:z.strictObject({start:clockSchema,end:clockSchema,timeZone:zoneSchema,url:sourceLinkSchema}).optional(),
});
export const chatVenueComparisonSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('choose-area'), choices: z.array(z.strictObject({ id: z.string().min(1).max(300), label: z.string().max(300) })).min(1).max(5) }),
  z.strictObject({ kind: z.literal('venues'), area: areaSchema, query: chatVenueSearchSchema,
    timeZone: zoneSchema, options: z.array(venueOption).max(3), found: z.number().int().nonnegative().max(20),
    timing: z.enum(['default', 'conversation', 'organizer']).optional(),
    evidenceLimited: z.boolean().optional(),
    message: z.string().max(250).optional(),
    searchNote: z.string().max(250).optional(),
    selected: chatVenueIdSchema.optional(),
  }),
  z.strictObject({ kind: z.literal('choose-time'), message: z.string().max(250),
    alternative: z.strictObject({date:localDateSchema,start:clockSchema}).optional() }),
]);
export const chatVenueResponseSchema = z.strictObject({
  vote: chatVenueIdSchema.nullable(),
  counts: z.record(chatVenueIdSchema, z.number().int().min(0).max(20)),
  routes: z.array(z.strictObject({
    memberId: recordId,
    mode: chatTravelModeSchema.optional(),
    minutes: z.record(chatVenueIdSchema, z.number().int().min(0).max(1440).nullable()),
  })).max(20),
  blocked: z.array(chatVenueIdSchema).max(3).default([]),
  canVote: z.boolean(),
});

export type ChatVenueSearch = z.infer<typeof chatVenueSearchSchema>;
export type ChatVenueIntent = z.infer<typeof chatVenueIntentSchema>;
export type ChatVenueComparison = z.infer<typeof chatVenueComparisonSchema>;
export type ChatVenueResults = Extract<ChatVenueComparison, {kind: 'venues'}>;
export type ChatRouteInput = z.infer<typeof chatRouteInputSchema>;
export type ChatTravelMode = z.infer<typeof chatTravelModeSchema>;
