import { z } from 'zod';
import { areaSchema, assessedPlaceSchema, clockSchema, localDateSchema, placeQuerySchema, sourceLinkSchema, zoneSchema } from './places.js';
import { recordId } from './saved.js';

export const chatVenueSearchSchema = placeQuerySchema.safeExtend({ date: localDateSchema, start: clockSchema });
export const chatRouteInputSchema = z.strictObject({ zip: z.string().regex(/^\d{5}$/), shareMinutes: z.boolean() });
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
  license: z.enum(['CC BY 4.0', 'CC BY-SA 4.0', 'CC0 1.0']),
}).refine(photo => {
  const filename = (path: string) => decodeURIComponent(path).replaceAll(' ', '_');
  try {
    return filename(new URL(photo.image).pathname.split('/').at(-1) ?? '') ===
      filename(new URL(photo.source).pathname.slice('/wiki/File:'.length));
  } catch { return false; }
}, {path: ['source'], message: 'The file page must reference the displayed image.'});
export type VenuePhoto = z.infer<typeof venuePhotoSchema>;
const venueOption = assessedPlaceSchema.extend({
  photo: venuePhotoSchema.optional(),
  priceSource: sourceLinkSchema.optional(),
});
export const chatVenueComparisonSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('choose-area'), choices: z.array(z.strictObject({ id: z.string().min(1).max(300), label: z.string().max(300) })).min(1).max(5) }),
  z.strictObject({ kind: z.literal('venues'), area: areaSchema, query: chatVenueSearchSchema,
    timeZone: zoneSchema, options: z.array(venueOption).max(3), found: z.number().int().nonnegative().max(20),
    selected: chatVenueIdSchema.optional(),
  }),
]);
export const chatVenueResponseSchema = z.strictObject({
  vote: chatVenueIdSchema.nullable(),
  counts: z.record(chatVenueIdSchema, z.number().int().min(0).max(20)),
  routes: z.array(z.strictObject({
    memberId: recordId,
    minutes: z.record(chatVenueIdSchema, z.number().int().min(0).max(1440).nullable()),
  })).max(20),
  blocked: z.array(chatVenueIdSchema).max(3).default([]),
  canVote: z.boolean(),
});

export type ChatVenueSearch = z.infer<typeof chatVenueSearchSchema>;
export type ChatVenueComparison = z.infer<typeof chatVenueComparisonSchema>;
export type ChatVenueResults = Extract<ChatVenueComparison, {kind: 'venues'}>;
export type ChatRouteInput = z.infer<typeof chatRouteInputSchema>;
