import { z } from 'zod';
import {
  assessPlaces, initialEvidence, localDateSchema, localInstant, localParts, normalizePlaceName, budgetCheck, budgetMeaning,
  clockSchema, current, participantForFact, proposalFactUsable, sourceLinkSchema, venuePhotoSchema, zoneSchema,
} from '@fuzl/planning';
import type { ChatTravelMode, ChatVenueSearch, ChatVenueResults, PlaceArea, PlaceCandidate, PlanningSummary, PlaceDiscovery } from '@fuzl/planning';
import { GeoapifyProvider } from '../places/provider.js';
import type { VenueProvider } from '../places/provider.js';
import type { SearchContext } from '../places/store.js';
import { ExtractionError } from '../extraction/errors.js';
import { reviewedVenueSources } from './venue-sources.js';

export interface ChatVenueProvider extends VenueProvider {
  resolve?: GeoapifyProvider['resolve'];
  searchResolved?: GeoapifyProvider['searchResolved'];
  driveTimes: GeoapifyProvider['driveTimes'];
}
export function chatVenueProvider(): ChatVenueProvider {
  if (process.env.VENUE_SEARCH_ENABLED !== 'true' || !process.env.GEOAPIFY_API_KEY) {
    throw new ExtractionError(503, 'places_unconfigured', 'Venue discovery is unavailable. Ask the organizer to check the Geoapify setup, then try again.');
  }
  return new GeoapifyProvider(process.env.GEOAPIFY_API_KEY);
}

const datedSource = z.strictObject({
  checkedOn: localDateSchema,
  url: sourceLinkSchema.refine(value => {
    const url = new URL(value);
    return url.protocol === 'https:' && ![...url.searchParams.keys()].some(key => /token|key|secret|invite|authorization/i.test(key));
  }),
});
const evidenceRegistry = z.array(z.strictObject({
  id: z.string().min(1).max(300), name: z.string().min(1).max(160), address: z.string().min(1).max(300),
  lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180),
  photo: venuePhotoSchema.optional(),
  price: datedSource.extend({ amount: z.number().finite().min(0).max(1000000), currency: z.string().regex(/^[A-Z]{3}$/), coverage:z.enum(['total','admission-only']).default('total') }).optional(),
  visitor: datedSource.extend({address:z.string().min(1).max(300)}).optional(),
  hours: datedSource.extend({timeZone:zoneSchema,closedWeekdays:z.array(z.number().int().min(0).max(6)).max(7),start:clockSchema.optional(),end:clockSchema.optional()})
    .refine(value=>!value.start&&!value.end||!!value.start&&!!value.end&&value.start<value.end).optional(),
})).max(100);

// Explicitly checked, licensed branch evidence. Provider listings and image
// URLs alone cannot establish a match, and this registry never fetches URLs.
export function venueEvidence(candidate: PlaceCandidate, now: number, configured = process.env.FUZL_VENUE_EVIDENCE_JSON) {
  if ((configured?.length??0)>100000 || !candidate.address || candidate.lat === null || candidate.lon === null) return null;
  try {
    const rows = evidenceRegistry.parse(configured?JSON.parse(configured):reviewedVenueSources);
    const matches = rows.filter(row => row.id === candidate.id &&
      normalizePlaceName(row.name) === normalizePlaceName(candidate.name) &&
      normalizePlaceName(row.address) === normalizePlaceName(candidate.address!) &&
      Math.abs(row.lat - candidate.lat!) < .0001 && Math.abs(row.lon - candidate.lon!) < .0001);
    if (matches.length !== 1) return null;
    const { photo, price, visitor, hours } = matches[0];
    const recent = (source?: {checkedOn:string}) => !!source && now >= Date.parse(source.checkedOn) && now - Date.parse(source.checkedOn) < 7 * 86400000;
    return { photo, price: recent(price)?price:undefined, visitor:recent(visitor)?visitor:undefined, hours:recent(hours)?hours:undefined };
  } catch { return null; }
}
export function knownVenueClosure(candidate:PlaceCandidate, query:ChatVenueSearch, now:number, registry?:string){
  const hours=venueEvidence(candidate,now,registry)?.hours;
  const at=query.timeZone&&localInstant(query.date,query.start,query.timeZone);
  if(!hours||typeof at!=='number')return false;
  const local=localParts(at,hours.timeZone),end=query.timeZone&&query.end?localInstant(query.date,query.end,query.timeZone):null;
  const until=end===null?null:localParts(end,hours.timeZone);
  return hours.closedWeekdays.includes(new Date(local.date+'T12:00:00Z').getUTCDay())||
    !!(hours.start&&hours.end&&(local.time<hours.start||local.time>=hours.end||until&&(until.date!==local.date||until.time>hours.end)));
}

export function futureWindow(query: ChatVenueSearch, zone: string, now: number) {
  const start = localInstant(query.date, query.start, zone);
  if (start === null || start <= now || query.end && localInstant(query.date, query.end, zone) === null) {
    throw new ExtractionError(422, 'venue_time', 'Choose a future date and an unambiguous local time for the outing.');
  }
}

export type ChatRoutes = { memberId: string; shared: boolean; minutes: Record<string, number | null>; mode?:ChatTravelMode }[];
const routeMode = {drive:/^(drive|driving|car)$/i,walk:/^(walk|walking|on foot)$/i,bicycle:/^(bike|biking|cycling|bicycle)$/i};
const categorySignals = {
  bowling:/\bbowl(?:ing)?\b/i,museum:/\b(?:museum|gallery)\b/i,cafe:/\b(?:cafe|café|coffee|dessert)\b/i,
  restaurant:/\b(?:dinner|lunch|restaurant)\b/i,park:/\b(?:park|walk|picnic)\b/i,
};
type Activity=keyof typeof categorySignals;
export function preferredVenueCategories(summary:PlanningSummary):Activity[] {
  const descriptions=summary.facts.filter(fact=>proposalFactUsable(fact,summary)).flatMap(fact=>
    (fact.kind==='activity'||fact.kind==='preference')&&fact.description?[fact.description]:[]);
  const affirmative=descriptions.filter(text=>!/\b(?:no|avoid|skip|not|never)\b/i.test(text));
  const named=(Object.keys(categorySignals) as Activity[]).filter(activity=>affirmative.some(text=>categorySignals[activity].test(text)));
  const calm=affirmative.some(text=>/\b(?:quiet|calm|low-key)\b/i.test(text));
  return [...new Set<Activity>([...named,...(calm?['museum','park','cafe'] as const:[])])];
}
export function routeConflicts(optionId: string, summary: PlanningSummary, routes: ChatRoutes, active: { id: string; planningParticipantId: string | null }[]) {
  return summary.facts.some(fact => {
    if (!current(fact) || fact.kind !== 'travel' || fact.strength !== 'firm' || fact.maxMinutes === null ||
      fact.status === 'conflicting' || !fact.mode) return false;
    const person = participantForFact(fact, summary);
    return routes.some(route => {
      const member = active.find(item => item.id === route.memberId);
      if (!member || !routeMode[route.mode??'drive'].test(fact.mode??'') || fact.subject.kind !== 'group' && (person === null || person !== member.id && person !== member.planningParticipantId)) return false;
      const minutes = route.minutes[optionId];
      return minutes != null && (fact.comparison === 'under' ? minutes >= fact.maxMinutes! : fact.comparison === 'at-most' && minutes > fact.maxMinutes!);
    });
  });
}

// Only sources selected for this comparison reach its public card DTO. The
// private budget thresholds and detailed fit vectors remain server-side.
export function compareVenues(area: PlaceArea, candidates: PlaceCandidate[], query: ChatVenueSearch, context: SearchContext, summary: PlanningSummary, now: number, registry = process.env.FUZL_VENUE_EVIDENCE_JSON, timing?:ChatVenueResults['timing']): ChatVenueResults {
  const zone = query.timeZone ?? area.timeZone;
  if (!zone) throw new ExtractionError(422, 'venue_zone', 'The listing area has no reliable time zone. Choose a local time zone and search again.');
  futureWindow(query, zone, now);
  const scopedQuery = { ...query, timeZone: zone };
  const byAddress = new Set<string>();
  const listings = candidates.filter(candidate => {
    if (candidate.source !== 'geoapify' || !candidate.address || candidate.lat === null || candidate.lon === null || !candidate.sourceUrl) return false;
    const key = normalizePlaceName(candidate.name) + ':' + normalizePlaceName(candidate.address);
    if (byAddress.has(key)) return false;
    byAddress.add(key);
    return true;
  });
  const evidence = new Map(listings.map(candidate => [candidate.id, venueEvidence(candidate, now, registry)]));
  const enriched = listings.map(candidate => {
    const price = evidence.get(candidate.id)?.price;
    if (!price || evidence.get(candidate.id)?.visitor) return candidate;
    const supporting = initialEvidence(candidate);
    const source = { kind: 'organizer' as const, url: price.url, checkedOn: price.checkedOn, verifiedForVenue: true };
    const address = supporting.claims.find(claim => claim.field === 'address');
    if (!address) return candidate;
    const priceValue = { amount: price.amount, currency: price.currency, basis: 'per-person' as const, coverage:price.coverage };
    return { ...candidate, evidence: {
      ...supporting,
      claims: [{ ...address, source }, { id: 'checked-price', field: 'price' as const, value: priceValue, addressId: address.id, source }],
      selected: { ...supporting.selected, price: 'checked-price' },
    } };
  });
  const checking = context.checkingSummary ?? summary;
  const result = assessPlaces(enriched, { ...area, timeZone: zone }, scopedQuery, checking, context.privateSpending, context.memories, context.visitHistory, context.participation, context.travel);
  const eligible = (result.ranked ?? []).filter(item => item.status !== 'does-not-fit' && !knownVenueClosure(item.candidate,scopedQuery,now,registry))
    .map(item => {
      const details = evidence.get(item.candidate.id);
      const price=details?.price;
      const candidate=price?{...item.candidate,price:{amount:price.amount,currency:price.currency,basis:'per-person' as const,coverage:price.coverage}}:item.candidate;
      return {
        ...item, candidate, checks: item.checks.filter(check => check.kind !== 'private-budget'), ranking: [], memory: undefined, discovery: undefined, travelBalance: undefined,
        nextStep: 'Review the remaining checks and confirm venue availability.',
        reason: item.status === 'fits' ? 'Meets the checked group constraints.' :
          price ? (price.coverage==='total'?'The venue publishes a per-person price.':'Adult admission is published. Check other costs before deciding.') :
          query.category === 'any' ? 'A listed venue within the search area.' : 'Matches the activity and search area.',
        ...(details?.photo ? { photo: details.photo } : {}),
        ...(details?.price ? { priceSource: details.price.url } : {}),
        ...(details?.visitor ? { visitor: details.visitor } : {}),
        ...(details?.hours?.start&&details.hours.end?{postedHours:{start:details.hours.start,end:details.hours.end,timeZone:details.hours.timeZone,url:details.hours.url}}:{}),
      };
    }).filter(item=>!firmBudgetConflict(item.candidate,checking)&&!firmStartConflict(scopedQuery,checking)&&
      !context.privateSpending.some(limit=>limit.state==='known'&&overMaximum(item.candidate,limit)));
  if(!timing)return {kind:'venues',area,query:scopedQuery,timeZone:zone,options:eligible.slice(0,3),found:candidates.length};
  const preferred=preferredVenueCategories(summary);
  const score=(item:typeof eligible[number]) => {
    const category=item.candidate.category;
    return Number(item.status==='fits')*20+Number(!!item.priceSource)*3+Number(!!item.photo)+Number(category!=='any'&&preferred.includes(category))*2;
  };
  eligible.sort((a,b)=>score(b)-score(a));
  const options:typeof eligible=[];
  const useful=eligible.some(item=>item.priceSource||item.status==='fits');
  for(const item of eligible){
    if(options.length>=(useful?3:2))break;
    if((!item.priceSource||query.category==='any')&&options.some(previous=>previous.candidate.category===item.candidate.category))continue;
    options.push(item);
  }
  for(const item of eligible){
    if(options.length===3)break;
    if(!options.includes(item)&&item.priceSource&&(item.photo||item.status==='fits'))options.push(item);
  }
  return {kind:'venues',area,query:scopedQuery,timeZone:zone,options,found:candidates.length,timing,evidenceLimited:options.some(item=>!item.priceSource||!item.photo||item.status!=='fits')};
}

// A source-linked tentative cap can keep a known over-budget option out of
// the shortlist without upgrading the underlying claim to confirmed.
export function firmBudgetConflict(candidate: PlaceCandidate, summary: PlanningSummary) {
  return summary.facts.some(fact => fact.kind === 'budget' && current(fact) && fact.strength === 'firm' &&
    fact.status !== 'conflicting' && (budgetCheck(candidate, budgetMeaning(fact, summary), 'budget', true).status === 'does-not-fit'||overMaximum(candidate,budgetMeaning(fact,summary))));
}
export function overMaximum(candidate:PlaceCandidate,limit:{amount:number|null;currency:string|null;basis?:string;comparison?:string}){
  const price=candidate.price;
  return price.coverage!=='unknown'&&price.basis==='per-person'&&(!limit.basis||limit.basis==='per-person')&&(!limit.comparison||limit.comparison==='maximum')&&
    !!price.currency&&price.currency===limit.currency&&price.amount!==null&&limit.amount!==null&&price.amount>limit.amount;
}

export async function discoverChatVenues(provider: ChatVenueProvider, query: ChatVenueSearch, now: number, signal: AbortSignal): Promise<PlaceDiscovery> {
  if (query.timeZone) futureWindow(query, query.timeZone, now);
  else if (Date.parse(query.date + 'T23:59:59Z') < now - 86400000) throw new ExtractionError(422, 'venue_time', 'Choose a future outing date before searching.');
  return provider.search({ area: query.area, radiusKm: query.radiusKm, category: query.category, resolutionId: query.resolutionId }, signal);
}

export function firmStartConflict(query: ChatVenueSearch, summary: PlanningSummary) {
  return summary.facts.some(fact => fact.kind === 'schedule' && current(fact) && fact.strength === 'firm' &&
    fact.status !== 'conflicting' && fact.exactDate !== null && fact.startTime !== null &&
    (query.date !== fact.exactDate || query.start < fact.startTime || (fact.endTime!==null
      ? query.start >= fact.endTime || query.end !== null && query.end > fact.endTime
      : !/\b(?:after|from|earliest)\b/i.test(fact.description??'')&&query.start!==fact.startTime)));
}
