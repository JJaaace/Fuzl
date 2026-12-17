import { z } from 'zod';
import {
  assessPlaces, initialEvidence, localDateSchema, localInstant, normalizePlaceName, budgetCheck, budgetMeaning,
  current, participantForFact, sourceLinkSchema, venuePhotoSchema,
} from '@fuzl/planning';
import type { ChatVenueSearch, ChatVenueResults, PlaceArea, PlaceCandidate, PlanningSummary, PlaceDiscovery } from '@fuzl/planning';
import { GeoapifyProvider } from '../places/provider.js';
import type { VenueProvider } from '../places/provider.js';
import type { SearchContext } from '../places/store.js';
import { ExtractionError } from '../extraction/errors.js';

export interface ChatVenueProvider extends VenueProvider {
  driveTimes(zip: string, targets: { lat: number; lon: number }[], signal: AbortSignal): Promise<(number | null)[]>;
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
  price: datedSource.extend({ amount: z.number().finite().min(0).max(1000000), currency: z.string().regex(/^[A-Z]{3}$/) }).optional(),
})).max(100);

// Explicitly checked, licensed branch evidence. Provider listings and image
// URLs alone cannot establish a match, and this registry never fetches URLs.
export function venueEvidence(candidate: PlaceCandidate, now: number, configured = process.env.FUZL_VENUE_EVIDENCE_JSON) {
  if (!configured || configured.length > 100000 || !candidate.address || candidate.lat === null || candidate.lon === null) return null;
  try {
    const rows = evidenceRegistry.parse(JSON.parse(configured));
    const matches = rows.filter(row => row.id === candidate.id &&
      normalizePlaceName(row.name) === normalizePlaceName(candidate.name) &&
      normalizePlaceName(row.address) === normalizePlaceName(candidate.address!) &&
      Math.abs(row.lat - candidate.lat!) < .0001 && Math.abs(row.lon - candidate.lon!) < .0001);
    if (matches.length !== 1) return null;
    const { photo, price } = matches[0];
    const age = price ? now - Date.parse(price.checkedOn) : Infinity;
    return { photo, price: age >= 0 && age < 7 * 86400000 ? price : undefined };
  } catch { return null; }
}

export function futureWindow(query: ChatVenueSearch, zone: string, now: number) {
  const start = localInstant(query.date, query.start, zone);
  if (start === null || start <= now || query.end && localInstant(query.date, query.end, zone) === null) {
    throw new ExtractionError(422, 'venue_time', 'Choose a future date and an unambiguous local time for the outing.');
  }
}

export type ChatRoutes = { memberId: string; shared: boolean; minutes: Record<string, number | null> }[];
export function routeConflicts(optionId: string, summary: PlanningSummary, routes: ChatRoutes, active: { id: string; planningParticipantId: string | null }[]) {
  return summary.facts.some(fact => {
    if (!current(fact) || fact.kind !== 'travel' || fact.strength !== 'firm' || fact.maxMinutes === null ||
      fact.status === 'conflicting' || !/^(drive|driving|car)$/i.test(fact.mode ?? '')) return false;
    const person = participantForFact(fact, summary);
    return routes.some(route => {
      const member = active.find(item => item.id === route.memberId);
      if (!member || fact.subject.kind !== 'group' && (person === null || person !== member.id && person !== member.planningParticipantId)) return false;
      const minutes = route.minutes[optionId];
      return minutes != null && (fact.comparison === 'under' ? minutes >= fact.maxMinutes! : fact.comparison === 'at-most' && minutes > fact.maxMinutes!);
    });
  });
}

// Only sources selected for this comparison reach its public card DTO. The
// private budget thresholds and detailed fit vectors remain server-side.
export function compareVenues(area: PlaceArea, candidates: PlaceCandidate[], query: ChatVenueSearch, context: SearchContext, summary: PlanningSummary, now: number, registry = process.env.FUZL_VENUE_EVIDENCE_JSON): ChatVenueResults {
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
    if (!price) return candidate;
    const supporting = initialEvidence(candidate);
    const source = { kind: 'organizer' as const, url: price.url, checkedOn: price.checkedOn, verifiedForVenue: true };
    const address = supporting.claims.find(claim => claim.field === 'address');
    if (!address) return candidate;
    const priceValue = { amount: price.amount, currency: price.currency, basis: 'per-person' as const, coverage: 'total' as const };
    return { ...candidate, evidence: {
      ...supporting,
      claims: [{ ...address, source }, { id: 'checked-price', field: 'price' as const, value: priceValue, addressId: address.id, source }],
      selected: { ...supporting.selected, price: 'checked-price' },
    } };
  });
  const checking = context.checkingSummary ?? summary;
  const result = assessPlaces(enriched, { ...area, timeZone: zone }, scopedQuery, checking, context.privateSpending, context.memories, context.visitHistory, context.participation, context.travel);
  const options = (result.ranked ?? [])
    .filter(item => item.status !== 'does-not-fit' && !firmBudgetConflict(item.candidate, checking) && !firmStartConflict(scopedQuery, checking))
    .slice(0, 3).map(item => {
      const details = evidence.get(item.candidate.id);
      return {
        ...item, checks: item.checks.filter(check => check.kind !== 'private-budget'), ranking: [], memory: undefined, discovery: undefined, travelBalance: undefined,
        nextStep: 'Review the remaining checks and confirm venue availability.',
        reason: item.status === 'fits' ? 'Meets the checked group constraints.' :
          query.category === 'any' ? 'A listed venue within the search area.' : 'Matches the activity and search area.',
        ...(details?.photo ? { photo: details.photo } : {}),
        ...(details?.price ? { priceSource: details.price.url } : {}),
      };
    });
  return { kind: 'venues', area, query: scopedQuery, timeZone: zone, options, found: candidates.length };
}

// A source-linked tentative cap can keep a known over-budget option out of
// the shortlist without upgrading the underlying claim to confirmed.
export function firmBudgetConflict(candidate: PlaceCandidate, summary: PlanningSummary) {
  return summary.facts.some(fact => fact.kind === 'budget' && current(fact) && fact.strength === 'firm' &&
    fact.status !== 'conflicting' && budgetCheck(candidate, budgetMeaning(fact, summary), 'budget', true).status === 'does-not-fit');
}

export async function discoverChatVenues(provider: ChatVenueProvider, query: ChatVenueSearch, now: number, signal: AbortSignal): Promise<PlaceDiscovery> {
  if (query.timeZone) futureWindow(query, query.timeZone, now);
  else if (Date.parse(query.date + 'T23:59:59Z') < now - 86400000) throw new ExtractionError(422, 'venue_time', 'Choose a future outing date before searching.');
  return provider.search({ area: query.area, radiusKm: query.radiusKm, category: query.category, resolutionId: query.resolutionId }, signal);
}

export function firmStartConflict(query: ChatVenueSearch, summary: PlanningSummary) {
  return summary.facts.some(fact => fact.kind === 'schedule' && current(fact) && fact.strength === 'firm' &&
    fact.status !== 'conflicting' && fact.exactDate !== null && fact.startTime !== null && fact.endTime !== null &&
    (query.date !== fact.exactDate || query.start < fact.startTime || query.start >= fact.endTime ||
      query.end !== null && query.end > fact.endTime));
}
