import { z } from 'zod';
import { areaSchema, assessedPlaceSchema, clockSchema, localDateSchema, placeQuerySchema, sourceLinkSchema, zoneSchema } from './places.js';
import { recordId } from './saved.js';

export const chatVenueSearchSchema = placeQuerySchema.safeExtend({ date: localDateSchema, start: clockSchema });
export const chatVenueIntentSchema = z.strictObject({ ...placeQuerySchema.shape,
  date: localDateSchema.nullable().default(null), start: clockSchema.nullable().default(null),
  end: clockSchema.nullable().default(null), timeZone: zoneSchema.nullable().default(null),
  category: placeQuerySchema.shape.category.default('any'), radiusKm: placeQuerySchema.shape.radiusKm.default(8),
}).refine(v=>!v.start || !v.end || v.end > v.start);
// An omitted area asks the server to resolve only explicit outing-location evidence.
export const chatVenueInputSchema = z.strictObject({...chatVenueIntentSchema.shape, area:placeQuerySchema.shape.area.nullable().default(null)})
  .refine(v=>!v.start || !v.end || v.end > v.start);
export type ChatVenueInput = z.infer<typeof chatVenueInputSchema>;
export const chatTravelModeSchema=z.enum(['drive','walk','bicycle']);
export const chatRouteInputSchema = z.strictObject({ zip: z.string().regex(/^\d{5}$/), shareMinutes: z.boolean(),mode:chatTravelModeSchema.optional() });
export const routeOriginSchema=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('zip'),text:z.string().regex(/^\d{5}$/)}),
  z.strictObject({kind:z.enum(['area','address']),text:z.string().trim().min(2).max(200).refine(text=>Array.from(text).every(char=>char.charCodeAt(0)>=32))}),
  z.strictObject({kind:z.literal('location'),lat:z.number().finite().min(-90).max(90),lon:z.number().finite().min(-180).max(180),accuracy:z.number().finite().min(0).max(50000)}),
]);
export const personalRouteInputSchema=z.strictObject({
  submissionId:recordId,previousId:recordId.nullable(),origin:routeOriginSchema,mode:chatTravelModeSchema,
  resolutionId:z.string().regex(/^[a-f0-9]{64}$/).optional(),
});
export const routeSharingSchema=z.strictObject({id:recordId,shared:z.boolean()});
export const routeClearSchema=z.strictObject({id:recordId});
export const routeStateSchema=z.strictObject({id:recordId,state:z.enum(['pending','choose-origin','ready','unavailable','cancelled','expired']),message:z.string().max(250).optional()});
export type RouteOrigin=z.infer<typeof routeOriginSchema>;
export type PersonalRouteInput=z.infer<typeof personalRouteInputSchema>;
export const ROUTE_TTL_MS=15*60*1000;
export const ROUTE_PENDING_MS=45000;
export const chatVenueIdSchema = z.string().min(1).max(300);

export const commonsPage = sourceLinkSchema.refine(value => {
  try{const url = new URL(value);
    return url.origin === 'https://commons.wikimedia.org' && url.pathname.startsWith('/wiki/File:') && !url.search && !url.hash;
  }catch{return false;}
});
function photoTracking(url:URL,kind:'original'|'thumbnail'){
  if(!url.search)return true;
  const pairs=[...url.searchParams];
  return pairs.length===3&&url.searchParams.get('utm_source')==='commons.wikimedia.org'&&url.searchParams.get('utm_campaign')==='imageinfo'&&url.searchParams.get('utm_content')===kind&&new Set(pairs.map(([key])=>key)).size===3;
}
const photoFile=(value:string)=>{
  try{const url=new URL(value);return url.origin==='https://upload.wikimedia.org'&&photoTracking(url,'original')&&!url.hash&&
    /^\/wikipedia\/commons\/[a-f0-9]\/[a-f0-9]{2}\/[^/]+\.(jpe?g|png|webp)$/i.test(url.pathname);}catch{return false;}
};
export const photoVenueSchema=z.strictObject({id:z.string().min(1).max(300),name:z.string().min(1).max(160),address:z.string().min(1).max(300),lat:z.number().min(-90).max(90),lon:z.number().min(-180).max(180)});
export const osmIdentitySchema=z.strictObject({type:z.enum(['n','w','r']),id:z.string().regex(/^[1-9]\d{0,15}$/),wikidata:z.string().regex(/^Q[1-9]\d{0,15}$/)});
export type PhotoIdentity=z.infer<typeof osmIdentitySchema>;
const photoDimensions=z.number().int().min(1).max(100000);
export const venuePhotoSchema = z.strictObject({
  image: sourceLinkSchema.refine(photoFile), source: commonsPage,
  credit: z.string().trim().min(1).max(500),
  license: z.enum(['CC BY 2.0','CC BY 4.0', 'CC BY-SA 4.0', 'CC BY-SA 3.0', 'CC0 1.0']),
  thumbnail:sourceLinkSchema.optional(),width:photoDimensions.optional(),height:photoDimensions.optional(),
  creditLine:z.string().max(1000).optional(),
  match:z.strictObject({venue:photoVenueSchema,method:z.enum(['reviewed-registry','wikidata-commons']),resolvedAt:z.string().datetime(),
    identity:osmIdentitySchema.optional(),entityRevision:z.number().int().positive().optional(),commonsPageId:z.number().int().positive().optional(),
    fileSha1:z.string().regex(/^[a-z0-9]{20,50}$/).optional(),depictsChecked:z.boolean().optional(),photographEvidence:z.enum(['camera-metadata','structured-photo']).optional(),
  }).refine(m=>m.method!=='wikidata-commons'||!!(m.identity&&m.entityRevision&&m.commonsPageId&&m.fileSha1&&m.photographEvidence)).optional(),
}).refine(photo => {
  const filename = (path: string) => decodeURIComponent(path).replaceAll(' ', '_');
  try {
    const original=new URL(photo.image),file=filename(original.pathname.split('/').at(-1)??'');
    if(file!==filename(new URL(photo.source).pathname.slice('/wiki/File:'.length))||file.includes('/')||file.includes('\\'))return false;
    if((photo.width===undefined)!==(photo.height===undefined))return false;
    if(!photo.thumbnail)return true;
    const thumb=new URL(photo.thumbnail),prefix=original.pathname.replace('/commons/','/commons/thumb/')+'/';
    return [original.origin,'https://thumb.wikimedia.org'].includes(thumb.origin)&&photoTracking(thumb,'thumbnail')&&!thumb.hash&&thumb.pathname.startsWith(prefix)&&
      filename(thumb.pathname.slice(prefix.length)).match(/^\d{2,4}px-/)?.[0]!==undefined&&
      filename(thumb.pathname.slice(prefix.length)).replace(/^\d{2,4}px-/,'')===file&&!!photo.width&&!!photo.height;
  } catch { return false; }
}, {path: ['source'], message: 'The source page and optional thumbnail must reference the displayed Commons file.'});
export type VenuePhoto = z.infer<typeof venuePhotoSchema>;
const venueOption = assessedPlaceSchema.extend({
  alternativeTo: z.string().min(1).max(80).optional(),
  activityLabel: z.string().min(1).max(80).optional(),
  activitySource: sourceLinkSchema.optional(),
  photo: venuePhotoSchema.optional(),
  priceSource: sourceLinkSchema.optional(),
  visitor: z.strictObject({address:z.string().max(300),url:sourceLinkSchema,checkedOn:localDateSchema}).optional(),
  postedHours:z.strictObject({start:clockSchema,end:clockSchema,timeZone:zoneSchema,url:sourceLinkSchema,date:localDateSchema.optional(),checkedOn:localDateSchema.optional()}).optional(),
}).refine(option=>{const venue=option.photo?.match?.venue,c=option.candidate;return !venue||venue.id===c.id&&venue.name===c.name&&venue.address===c.address&&venue.lat===c.lat&&venue.lon===c.lon;},{path:['photo','match'],message:'The photo must match this venue snapshot.'});
export const availabilityReviewSchema=z.array(z.strictObject({
  factId:z.string().min(1).max(80),participantId:z.string().min(1).max(80).nullable(),
  dates:z.array(z.strictObject({date:localDateSchema,assumedYear:z.boolean()})).max(4),moreDates:z.boolean(),
  start:clockSchema.nullable(),end:clockSchema.nullable(),
  status:z.enum(['proposed','tentative','confirmed','conflicting']),strength:z.enum(['firm','flexible','unknown']),reviewed:z.boolean(),
})).max(60);
export type AvailabilityReview=z.infer<typeof availabilityReviewSchema>;
export const chatVenueComparisonSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('choose-area'), choices: z.array(z.strictObject({ id: z.string().min(1).max(300), label: z.string().max(300) })).max(5), intent:chatVenueIntentSchema.optional(), message:z.string().max(250).optional() }),
  z.strictObject({ kind: z.literal('venues'), area: areaSchema, query: chatVenueSearchSchema,
    timeZone: zoneSchema, options: z.array(venueOption).max(3), found: z.number().int().nonnegative().max(20),
    timing: z.enum(['default', 'conversation', 'organizer']).optional(),timingNote:z.string().max(200).optional(),
    evidenceLimited: z.boolean().optional(),
    recommendedId: chatVenueIdSchema.optional(),
    partialDiscovery: z.boolean().optional(),
    review: z.enum(['budget','activity']).optional(),
    message: z.string().max(250).optional(),
    searchNote: z.string().max(250).optional(),
    selected: chatVenueIdSchema.optional(),
  }),
  z.strictObject({ kind: z.literal('choose-time'), message: z.string().max(250),
    availability:availabilityReviewSchema.optional(),
    alternative: z.strictObject({date:localDateSchema,start:clockSchema}).optional() }),
]);
const personalFitRowSchema = z.strictObject({
  kind: z.enum(['activity', 'spending', 'travel', 'discovery']),
  status: z.enum(['match', 'conflict', 'unknown', 'info']),
  detail: z.string().min(1).max(240),
});
export type PersonalFitRow = z.infer<typeof personalFitRowSchema>;
export const chatVenueResponseSchema = z.strictObject({
  vote: chatVenueIdSchema.nullable(),
  counts: z.record(chatVenueIdSchema, z.number().int().min(0).max(20)),
  routes: z.array(z.strictObject({
    memberId: recordId,
    mode: chatTravelModeSchema.optional(),
    minutes: z.record(chatVenueIdSchema, z.number().int().min(0).max(1440).nullable()),
    id:recordId.optional(),shared:z.boolean().optional(),originKind:z.enum(['zip','area','address','location']).optional(),
    approximate:z.boolean().optional(),accuracy:z.number().min(0).max(50000).optional(),
    checkedAt:z.string().datetime().optional(),expiresAt:z.string().datetime().optional(),
    meters:z.record(chatVenueIdSchema,z.number().finite().nonnegative().max(10000000).nullable()).optional(),
  })).max(20),
  routeState:routeStateSchema.nullable().optional(),
  canRoute:z.boolean().optional(),
  routeUnavailableReason:z.string().max(600).optional(),
  routeNotice:z.string().max(600).optional(),
  blocked: z.array(chatVenueIdSchema).max(3).default([]),
  personalBlocked:z.array(chatVenueIdSchema).max(3).default([]),
  canVote: z.boolean(),
  timingIssue: z.string().max(1200).optional(),
  availability:availabilityReviewSchema.optional(),
  personalFit: z.array(z.strictObject({ optionId: chatVenueIdSchema, rows: z.array(personalFitRowSchema).max(4) })).max(3).optional(),
});
export const personalRouteResponseSchema=z.union([
  chatVenueResponseSchema,
  z.strictObject({kind:z.literal('choose-origin'),id:recordId,choices:z.array(z.strictObject({id:z.string().regex(/^[a-f0-9]{64}$/),label:z.string().max(300)})).min(1).max(5)}),
]);

export type ChatVenueSearch = z.infer<typeof chatVenueSearchSchema>;
export type ChatVenueIntent = z.infer<typeof chatVenueIntentSchema>;
export type ChatVenueComparison = z.infer<typeof chatVenueComparisonSchema>;
export type ChatVenueResults = Extract<ChatVenueComparison, {kind: 'venues'}>;
export type ChatRouteInput = z.infer<typeof chatRouteInputSchema>;
export type ChatTravelMode = z.infer<typeof chatTravelModeSchema>;
