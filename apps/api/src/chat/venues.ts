import { z } from 'zod';
import {
  assessPlaces, initialEvidence, localDateSchema, localInstant, localParts, normalizePlaceName, budgetCheck, budgetMeaning,
  clockSchema, current, participantForFact, placeEvidence, sourceLinkSchema, venuePhotoSchema, zoneSchema, venueActivityIntent, venueActivityMatch, selectRelevantVenues, venuePreferenceScore, venueEvidenceScore, isHistoryMuseum, proposalFactUsable, rankDiscovery, unknownPrice,
} from '@fuzl/planning';
import type { ChatTravelMode, ChatVenueSearch, ChatVenueResults, PlaceArea, PlaceCandidate, PlanningSummary, PlaceDiscovery } from '@fuzl/planning';
import { GeoapifyProvider, listingAdmissionAllowed } from '../places/provider.js';
import type { VenueProvider } from '../places/provider.js';
import type { SearchContext } from '../places/store.js';
import { ExtractionError } from '../extraction/errors.js';
import { reviewedVenueSources } from './venue-sources.js';
import { accountPreferenceOrder, outingDiscoveryPreference } from './preference-ranking.js';
import type { ParticipantPreferences } from './preference-ranking.js';

// A corrected address never inherits the listing's old routing coordinates.
export function venueRouteTargets(venues:ChatVenueResults){
  const options=venues.selected?venues.options.filter(option=>option.candidate.id===venues.selected):venues.options;
  return options.flatMap(({candidate})=>{
    const details=placeEvidence(candidate),point=details.effective;
    return candidate.listing?.issue||details.evidence.listingChanged||details.addressConflict&&details.addressNeedsChecking||point.lat===null||point.lon===null
      ?[]:[{id:candidate.id,lat:point.lat,lon:point.lon}];
  });
}

export interface ChatVenueProvider extends VenueProvider {
  readonly httpRequests?:number;
  resolve?: GeoapifyProvider['resolve'];
  searchResolved?: GeoapifyProvider['searchResolved'];
  driveTimes: GeoapifyProvider['driveTimes'];
  personalRoutes?:GeoapifyProvider['personalRoutes'];
  photoIdentity?:GeoapifyProvider['photoIdentity'];
  enrichListing?:GeoapifyProvider['enrichListing'];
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
const dayMs = 86400000;
const operatingSource = datedSource.extend({ status:z.enum(['closed','relocated']), reviewOn:localDateSchema.optional() })
  .refine(value => !value.reviewOn || value.reviewOn > value.checkedOn && Date.parse(value.reviewOn) - Date.parse(value.checkedOn) <= 90 * dayMs);
const evidenceRegistry = z.array(z.strictObject({
  id: z.string().min(1).max(300), name: z.string().min(1).max(160), address: z.string().min(1).max(300),
  lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180),
  photo: venuePhotoSchema.optional(),
  price: datedSource.extend({ amount: z.number().finite().min(0).max(1000000), currency: z.string().regex(/^[A-Z]{3}$/), coverage:z.enum(['total','admission-only']).default('total') }).optional(),
  visitor: datedSource.extend({address:z.string().min(1).max(300)}).optional(),
  historyMuseum: datedSource.optional(),
  operating: operatingSource.optional(),
  hours: datedSource.extend({timeZone:zoneSchema,closedWeekdays:z.array(z.number().int().min(0).max(6)).max(7),date:localDateSchema.optional(),closed:z.boolean().optional(),start:clockSchema.optional(),end:clockSchema.optional()})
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
    const { photo, price, visitor, hours, historyMuseum, operating } = matches[0];
    const recent = (source?: {checkedOn:string}, reviewOn?: string) => {
      if (!source) return false;
      const checkedAt = Date.parse(source.checkedOn);
      return now >= checkedAt && now < (reviewOn ? Date.parse(reviewOn) : checkedAt + 7 * dayMs);
    };
    return { photo, price: recent(price)?price:undefined, visitor:recent(visitor)?visitor:undefined, hours:recent(hours)?hours:undefined, historyMuseum:recent(historyMuseum)?historyMuseum:undefined, operating:recent(operating,operating?.reviewOn)?operating:undefined };
  } catch { return null; }
}
// The provider adapter only emits this exact amount for a matched OSM fee=no
// attraction. Keep listing evidence distinct from reviewed official pricing.
export function providerAdmissionSource(candidate:PlaceCandidate){
  const identity=candidate.providerIdentity,price=candidate.price;
  if(candidate.source!=='geoapify'||!identity||price.amount===null||!listingAdmissionAllowed(candidate.category,price.amount)||!price.currency||price.basis!=='per-person'||price.coverage!=='admission-only')return null;
  const url=`https://www.openstreetmap.org/${({n:'node',w:'way',r:'relation'} as const)[identity.type]}/${identity.id}`;
  return candidate.sourceUrl===url?url:null;
}

export function currentVenuePrice(option: ChatVenueResults['options'][number], now: number, evidence = venueEvidence(option.candidate, now)) {
  const { candidate, priceSource } = option;
  if (!priceSource) return false;
  if (priceSource === providerAdmissionSource(candidate)) {
    const age = now - Date.parse(candidate.retrievedAt);
    return age >= 0 && age < dayMs;
  }
  const price = evidence?.price;
  return !!price && price.url === priceSource && price.amount === candidate.price.amount &&
    price.currency === candidate.price.currency && price.coverage === candidate.price.coverage && candidate.price.basis === 'per-person';
}
// Old receipts are immutable. Project unsupported free-activity quotes as
// unresolved for review, while retaining their original evidence in storage.
const freeActivityPriceWarning='Free entry does not establish the price of this activity. Check the current activity price.';
export function hasUnsupportedListingPrice(option:ChatVenueResults['options'][number]){
  const {candidate,priceSource}=option;
  return candidate.source==='geoapify'&&candidate.price.amount===0&&
    candidate.price.coverage==='admission-only'&&!!priceSource&&priceSource===candidate.sourceUrl&&
    priceSource.startsWith('https://www.openstreetmap.org/')&&!listingAdmissionAllowed(candidate.category,0);
}
export function reviewListingPrices(comparison:ChatVenueResults):ChatVenueResults{
  if(comparison.selected||!comparison.options.some(hasUnsupportedListingPrice))return comparison;
  return {...comparison,recommendedId:undefined,evidenceLimited:true,
    message:'Some listed fees do not establish activity prices. Review current prices before choosing.',
    options:comparison.options.map(option=>{
      if(!hasUnsupportedListingPrice(option))return option;
      const evidence=option.candidate.evidence;
      return {...option,priceSource:undefined,candidate:{...option.candidate,price:unknownPrice,...(evidence?{evidence:{...evidence,
        claims:evidence.claims.filter(claim=>claim.field!=='price'||claim.source.url!==option.priceSource),
        selected:{...evidence.selected,price:null}}}:{})},
        status:option.status==='fits'?'needs-checking':option.status,
        reason:`${activityReasons[option.candidate.category]}. Activity price needs checking.`,
        checks:[...option.checks.filter(check=>check.kind!=='budget'||check.status==='does-not-fit'),{kind:'budget',status:'needs-checking',detail:freeActivityPriceWarning}],
        nextStep:'Confirm the activity price before choosing.'};
    })};
}
export function knownVenueClosure(candidate:PlaceCandidate, query:ChatVenueSearch, now:number, registry?:string){
  return candidate.listing?.issue === 'reported-closed' || reviewedVenueClosesWindow(venueEvidence(candidate,now,registry),query);
}
function reviewedVenueClosesWindow(evidence: ReturnType<typeof venueEvidence> | undefined, query: ChatVenueSearch){
  if (evidence?.operating) return true;
  const hours=evidence?.hours;
  const at=query.timeZone&&localInstant(query.date,query.start,query.timeZone);
  if(!hours||typeof at!=='number')return false;
  const local=localParts(at,hours.timeZone),end=query.timeZone&&query.end?localInstant(query.date,query.end,query.timeZone):null;
  const until=end===null?null:localParts(end,hours.timeZone);
  if(hours.date&&hours.date!==local.date)return false;
  if(hours.date&&hours.closed)return true;
  return hours.closedWeekdays.includes(new Date(local.date+'T12:00:00Z').getUTCDay())||
    !!(hours.start&&hours.end&&(local.time<hours.start||local.time>=hours.end||until&&(until.date!==local.date||until.time>hours.end)));
}

export function reviewVenueAvailability(comparison: ChatVenueResults, now: number): ChatVenueResults {
  if (comparison.selected) return comparison;
  const unavailable = new Set(comparison.options.filter(({ candidate }) => candidate.listing?.issue || knownVenueClosure(candidate, comparison.query, now)));
  if (!unavailable.size) return comparison;
  return { ...comparison, evidenceLimited: true,
    recommendedId: [...unavailable].some(option => option.candidate.id === comparison.recommendedId) ? undefined : comparison.recommendedId,
    options: comparison.options.map(option => unavailable.has(option) ? { ...option, status: 'does-not-fit',
      reason: option.candidate.listing?.issue === 'branch-conflict' ? 'Venue listings disagree on this branch’s location.' : 'Current venue evidence indicates this branch is unavailable for the proposed outing.',
      nextStep: 'Choose another option or check current venue information.',
    } : option),
  };
}

// Only parse a narrow, unambiguous weekly opening-hours form for weak ranking
// evidence. Complex holiday/seasonal rules are displayed without interpretation.
function regularHoursSupport(candidate:PlaceCandidate,query:ChatVenueSearch){
  const hours=candidate.hours;
  if(hours.kind!=='regular'||!hours.text||!hours.timeZone||!query.timeZone)return false;
  const start=localInstant(query.date,query.start,query.timeZone),end=query.end?localInstant(query.date,query.end,query.timeZone):null;
  if(start===null||end===null)return false;
  const local=localParts(start,hours.timeZone),until=localParts(end,hours.timeZone);
  if(local.date!==until.date)return false;
  if(hours.text==='24/7')return true;
  const days=['Su','Mo','Tu','We','Th','Fr','Sa'];
  const match=hours.text.match(/^(Su|Mo|Tu|We|Th|Fr|Sa)(?:-(Su|Mo|Tu|We|Th|Fr|Sa))? (\d{2}:\d{2})-(\d{2}:\d{2})$/);
  if(!match||!clockSchema.safeParse(match[3]).success||!clockSchema.safeParse(match[4]).success||match[3]>=match[4])return false;
  const first=days.indexOf(match[1]),last=days.indexOf(match[2]??match[1]),day=new Date(local.date+'T12:00:00Z').getUTCDay();
  return (first<=last?day>=first&&day<=last:day>=first||day<=last)&&local.time>=match[3]&&until.time<=match[4];
}
export function firmVenueActivityConflict(candidate:PlaceCandidate,summary:PlanningSummary,historyEvidence=false){
  const intent=venueActivityIntent(summary,true);
  return venueActivityMatch(candidate,{...intent,preferred:[],discouraged:[],alternatives:false,indoor:intent.indoor==='firm'?'firm':null},historyEvidence)==='excluded';
}
const activityReasons:Record<PlaceCandidate['category'],string>={
  any:'Outing idea',museum:'Explore museum exhibits',gallery:'Browse art exhibitions','arts-centre':'Explore an arts centre',bowling:'Play a round of bowling',arcade:'Play arcade games','escape-room':'Try an escape game',cinema:'Catch a film',aquarium:'Explore aquarium exhibits',planetarium:'Explore a planetarium',climbing:'Try climbing',park:'Spend time outdoors',cafe:'Meet over coffee or dessert',restaurant:'Share a meal',
};
export function futureWindow(query: ChatVenueSearch, zone: string, now: number) {
  const start = localInstant(query.date, query.start, zone);
  if (start === null || start <= now || query.end && localInstant(query.date, query.end, zone) === null) {
    throw new ExtractionError(422, 'venue_time', 'Choose a future date and an unambiguous local time for the outing.');
  }
}

export type ChatRoutes = { memberId: string; shared: boolean; minutes: Record<string, number | null>; mode?:ChatTravelMode;
  id?:string;originKind?:'zip'|'area'|'address'|'location';approximate?:boolean;accuracy?:number;checkedAt?:string;expiresAt?:string;meters?:Record<string,number|null> }[];
const routeMode = {drive:/^(drive|driving|car)$/i,walk:/^(walk|walking|on foot)$/i,bicycle:/^(bike|biking|cycling|bicycle)$/i};
export function routeModeMatches(mode: ChatTravelMode, reported: string) { return routeMode[mode].test(reported); }
export function preferredVenueCategories(summary:PlanningSummary) { return venueActivityIntent(summary).categories; }
// A common per-person ticket/activity price cannot satisfy contradictory
// explicit bounds in the same currency. Public claims only; private limits
// continue to be checked individually without exposing their existence.
export function conflictingPublicBudgets(summary:PlanningSummary){
  const bounds=new Map<string,{min:number;max:number}>();
  for(const fact of summary.facts){
    if(fact.kind!=='budget'||fact.guest||fact.strength!=='firm'||!proposalFactUsable(fact,summary))continue;
    const limit=budgetMeaning(fact,summary);
    if(limit.amount===null||!limit.currency||limit.basis!=='per-person'||limit.comparison==='unknown')continue;
    const current=bounds.get(limit.currency)??{min:0,max:Infinity};
    if(limit.comparison==='minimum'||limit.comparison==='exact')current.min=Math.max(current.min,limit.amount);
    if(limit.comparison==='maximum'||limit.comparison==='exact')current.max=Math.min(current.max,limit.amount);
    bounds.set(limit.currency,current);
  }
  return [...bounds.values()].some(bound=>bound.min>bound.max);
}

export function routeConflicts(optionId: string, summary: PlanningSummary, routes: ChatRoutes, active: { id: string; planningParticipantId: string | null }[]) {
  return summary.facts.some(fact => {
    if (!current(fact) || fact.kind !== 'travel' || fact.strength !== 'firm' || fact.maxMinutes === null ||
      fact.status === 'conflicting' || !fact.mode) return false;
    const person = participantForFact(fact, summary);
    return routes.some(route => {
      const member = active.find(item => item.id === route.memberId);
      if (!member || !routeModeMatches(route.mode??'drive', fact.mode??'') || fact.subject.kind !== 'group' && (person === null || person !== member.id && person !== member.planningParticipantId)) return false;
      const minutes = route.minutes[optionId];
      return minutes != null && (fact.comparison === 'under' ? minutes >= fact.maxMinutes! : fact.comparison === 'at-most' && minutes > fact.maxMinutes!);
    });
  });
}

// Only sources selected for this comparison reach its public card DTO. The
// private budget thresholds and detailed fit vectors remain server-side.
export function compareVenues(area: PlaceArea, candidates: PlaceCandidate[], query: ChatVenueSearch, context: SearchContext, summary: PlanningSummary, now: number, registry = process.env.FUZL_VENUE_EVIDENCE_JSON, timing?:ChatVenueResults['timing'], publicSummary = summary, profiles: readonly ParticipantPreferences[] = []): ChatVenueResults {
  const zone = query.timeZone ?? area.timeZone;
  if (!zone) throw new ExtractionError(422, 'venue_zone', 'The listing area has no reliable time zone. Choose a local time zone and search again.');
  futureWindow(query, zone, now);
  const scopedQuery = { ...query, timeZone: zone };
  if(conflictingPublicBudgets(publicSummary))return {kind:'venues',area,query:scopedQuery,timeZone:zone,options:[],found:candidates.length,review:'budget',message:'The group’s stated per-person spending requirements do not overlap. Review the limits in People before choosing.'};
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
    const details=evidence.get(candidate.id);
    const price=details?.price,hours=details?.hours;
    const dated=hours?.date&&((hours.start&&hours.end)||hours.closed)?{kind:'date-specific' as const,text:null,date:hours.date,start:hours.start??null,end:hours.end??null,timeZone:hours.timeZone,closed:!!hours.closed}:null;
    if ((!price&&!dated) || details?.visitor) return candidate;
    const supporting = initialEvidence(candidate);
    const source = { kind: 'official-page' as const, url: (price??hours)!.url, checkedOn: (price??hours)!.checkedOn, verifiedForVenue: true };
    const address = supporting.claims.find(claim => claim.field === 'address');
    if (!address) return candidate;
    const priceClaim=price?{ id:'checked-price',field:'price' as const,value:{amount:price.amount,currency:price.currency,basis:'per-person' as const,coverage:price.coverage},addressId:address.id,source:{...source,url:price.url,checkedOn:price.checkedOn}}:null;
    const hoursClaim=dated&&hours?{id:'checked-hours',field:'hours' as const,value:dated,addressId:address.id,source:{...source,url:hours.url,checkedOn:hours.checkedOn}}:null;
    return { ...candidate, evidence: {
      ...supporting,
      claims:[{...address,source},...(priceClaim?[priceClaim]:supporting.claims.filter(claim=>claim.field==='price')),...(hoursClaim?[hoursClaim]:supporting.claims.filter(claim=>claim.field==='hours'))],
      selected:{...supporting.selected,price:priceClaim?.id??null,hours:hoursClaim?.id??null},
    } };
  });
  const checking = context.checkingSummary ?? summary;
  const intent = venueActivityIntent(publicSummary);
  const historyIds = new Set(listings.filter(candidate => evidence.get(candidate.id)?.historyMuseum).map(candidate => candidate.id));
  const result = assessPlaces(enriched, { ...area, timeZone: zone }, scopedQuery, checking, context.privateSpending, context.memories, context.visitHistory, context.participation, context.travel);
  const discovery = outingDiscoveryPreference(publicSummary, intent);
  const ordered=rankDiscovery(result.ranked??[],discovery??'balanced').ordered;
  const eligible = ordered.filter(item => item.status !== 'does-not-fit' && !reviewedVenueClosesWindow(evidence.get(item.candidate.id),scopedQuery))
    .map(item => {
      const details = evidence.get(item.candidate.id);
      const price=details?.price;
      const candidate=price?{...item.candidate,price:{amount:price.amount,currency:price.currency,basis:'per-person' as const,coverage:price.coverage}}:item.candidate;
      const checks=item.checks.filter(check=>check.kind!=='private-budget');
      if(candidate.listing?.conflicts?.includes('price'))checks.push({kind:'budget',status:'needs-checking',detail:'Listing price sources disagree. Confirm the current amount.'});
      if(candidate.listing?.conflicts?.length)checks.push({kind:'constraint',status:'needs-checking',detail:'Venue listing details disagree; confirm the conflicting information.',blocking:true});
      if(intent.indoor&&candidate.listing?.indoor!==true)checks.push({kind:'constraint',status:'needs-checking',detail:'Indoor activity and access need checking.',blocking:intent.indoor==='firm'});
      if(intent.youngestAge!==null&&candidate.listing?.minimumAge===undefined)checks.push({kind:'constraint',status:'needs-checking',detail:'Age restrictions need checking.'});
      if(candidate.listing?.reservation==='required')checks.push({kind:'booking',status:'needs-checking',detail:'Listing says a reservation is required; availability is unknown.'});
      // Native unreviewed travel facts may be represented as general constraints
      // by the shared checker. Retain an explicit travel unknown for the cards.
      if(!checks.some(check=>check.kind==='travel'))checks.push({kind:'travel',status:'needs-checking',detail:'Personal route estimates are needed to check travel limits.'});
      const status=item.status==='fits'&&checks.some(check=>check.status!=='fits'&&check.blocking!==false)?'needs-checking' as const:item.status;
      return {
        ...item, candidate, status, checks, regularHoursSupported:regularHoursSupport(candidate,scopedQuery), datedHoursSupported:item.checks.some(check=>check.kind==='timing'&&check.status==='fits'&&check.detail.startsWith('Compared the chosen window')), ranking: [], memory: undefined, travelBalance: undefined,
        nextStep: 'Review the remaining checks and confirm venue availability.',
        reason: status === 'fits' ? 'Meets the checked group constraints.' :
          price ? (price.coverage==='total'?'The venue publishes a per-person price.':'Adult admission is published. Check other costs before deciding.') :
          query.category === 'any' ? 'A listed venue within the search area.' : 'Matches the activity and search area.',
        ...(details?.photo ? { photo: {...details.photo,match:{venue:{id:candidate.id,name:candidate.name,address:candidate.address!,lat:candidate.lat!,lon:candidate.lon!},method:'reviewed-registry' as const,resolvedAt:new Date(now).toISOString()}} } : {}),
        ...(details?.price ? { priceSource: details.price.url } : providerAdmissionSource(candidate) ? {priceSource:providerAdmissionSource(candidate)!}:{}),
        ...(details?.visitor ? { visitor: details.visitor } : {}),
        ...(details?.hours?.start&&details.hours.end?{postedHours:{start:details.hours.start,end:details.hours.end,timeZone:details.hours.timeZone,url:details.hours.url,checkedOn:details.hours.checkedOn,...(details.hours.date?{date:details.hours.date}:{})}}:{}),
        ...(details?.historyMuseum?{activitySource:details.historyMuseum.url}:{}),
      };
    }).filter(item=>!firmBudgetConflict(item.candidate,checking)&&!firmStartConflict(scopedQuery,checking)&&
      !context.privateSpending.some(limit=>limit.state==='known'&&overMaximum(item.candidate,limit))&&
      !firmVenueActivityConflict(item.candidate,checking,historyIds.has(item.candidate.id)));
  const pertinent = eligible.filter(item => venueActivityMatch(item.candidate, intent, historyIds.has(item.candidate.id)) === 'match');
  const personalOrder = profiles.length ? accountPreferenceOrder(pertinent, profiles, checking, scopedQuery, context, discovery) : undefined;
  const selected=selectRelevantVenues(eligible,intent,historyIds,personalOrder);
  const primary=selected.filter(item=>!item.alternativeTo);
  const leader=primary[0],runnerUp=primary[1];
  const score=(item:typeof leader)=>venuePreferenceScore(item.candidate,intent,historyIds.has(item.candidate.id))+venueEvidenceScore(item);
  // A pick needs a meaningful, public evidence advantage. Equal unknowns and
  // optional alternatives deliberately have no automatic winner.
  const betterFit=leader?.status==='fits'&&runnerUp?.status!=='fits';
  const betterEvidence=!!leader&&venueEvidenceScore(leader)>(runnerUp?venueEvidenceScore(runnerUp):0)&&(!runnerUp||score(leader)>score(runnerUp));
  const recommendedId=leader&&(betterFit||betterEvidence)?leader.candidate.id:undefined;
  const options=selected.map(({regularHoursSupported,datedHoursSupported,...item})=>{
    const candidate=item.candidate;
    const activity=isHistoryMuseum(candidate,historyIds.has(candidate.id))?'Explore local history':activityReasons[candidate.category];
    const reason=item.alternativeTo?`${activity}. Optional alternative to ${item.alternativeTo}.`:
      intent.nonFood?`${activity} for an outing beyond food.`:
      intent.creative&&['gallery','arts-centre'].includes(candidate.category)?`${activity} — a creative activity to consider.`:
      intent.label?`${activity}; matches the ${intent.label==='requested activity'?'requested activity':`requested ${intent.label}`}.`:`${activity}.`;
    const advantage=item.candidate.id===recommendedId?(item.priceSource?item.candidate.price.coverage==='total'?' Published total price.':' Listed admission; other costs unknown.':datedHoursSupported?' Date-specific hours support the window.':regularHoursSupported?' Regular hours suggest a match; confirm the date.':candidate.listing?.indoor===true?' Listed as indoors.':' Stronger activity match.') : '';
    return {...item,discovery:undefined,reason:reason+advantage};
  });
  const activityAvailable=listings.some(candidate=>venueActivityMatch(candidate,intent,historyIds.has(candidate.id))==='match');
  const message=!options.some(item=>!item.alternativeTo) ? intent.nonFood&&options.length?'Only food-based alternatives were found. Widen the radius to look for activities beyond food.':intent.required.length&&!intent.categories.length ?
    'The firm activity requirements have no common supported category. Review the activity requirements in Plan before searching again.' :
    !candidates.length ? 'No venues were listed. Try a wider radius in Refine.' : intent.label&&!activityAvailable ?
    `No listed ${intent.label} matched this search. Try a wider radius in Refine; your requirements stay in place.` :
    'No returned venue clears both the firm checks and venue evidence checks. Review the constraints or widen the radius in Refine without changing your limits.' : undefined;
  const searchNote=intent.calm||intent.novelty?'Listing categories do not verify quietness, popularity or novelty. Check those details before deciding.':undefined;
  return {kind:'venues',area,query:scopedQuery,timeZone:zone,options,found:candidates.length,...(recommendedId?{recommendedId}:{}),...(intent.required.length&&!intent.categories.length?{review:'activity' as const}:{}),...(timing?{timing}:{}),message,searchNote,
    evidenceLimited:options.some(item=>!item.priceSource||!item.photo||item.status!=='fits')};
}

// A source-linked tentative cap can keep a known over-budget option out of
// the shortlist without upgrading the underlying claim to confirmed.
export function firmBudgetConflict(candidate: PlaceCandidate, summary: PlanningSummary) {
  return summary.facts.some(fact => fact.kind === 'budget' && current(fact) && fact.strength === 'firm' &&
    fact.status !== 'conflicting' && (budgetCheck(candidate, budgetMeaning(fact, summary), 'budget', true).status === 'does-not-fit'||overMaximum(candidate,budgetMeaning(fact,summary))));
}
export function overMaximum(candidate:PlaceCandidate,limit:{amount:number|null;currency:string|null;basis?:string;comparison?:string}){
  const price=candidate.price;
  return price.coverage!=='unknown'&&price.basis==='per-person'&&(!limit.basis||limit.basis==='per-person')&&(!limit.comparison||limit.comparison==='maximum'||limit.comparison==='exact')&&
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
