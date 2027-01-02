import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptySummary, placeEvidence } from '@fuzl/planning';
import type { ChatVenueSearch, PlaceCandidate } from '@fuzl/planning';
import { GeoapifyProvider } from '../places/provider.js';
import { compareVenues, knownVenueClosure, reviewVenueAvailability, venueRouteTargets } from './venues.js';
import { reviewedVenueSources } from './venue-sources.js';

const now = Date.parse('2027-01-01T16:05:00Z');
const area = { label: 'Columbus, OH', city: 'Columbus', state: 'OH', lat: 39.962, lon: -83, timeZone: 'America/New_York' };
const query: ChatVenueSearch = { area: area.label, category: 'any', radiusKm: 8, date: '2027-01-15', start: '14:00', end: '16:00', timeZone: area.timeZone };
const signal = new AbortController().signal;

// Public branch identifiers and labels from the ready receipts. Coordinates
// and upstream payloads below are synthetic. The hosted raw details were not retained.
const branch = (placeId: string, osmId: number, name: string, street: string, tag: string, raw: Record<string, unknown> = {}) => ({
  place_id: placeId, name, formatted: `${name}, ${street}, Columbus, OH 43215, United States of America`,
  lat: area.lat, lon: area.lon, categories: [tag], timezone: { name: area.timeZone },
  datasource: { sourcename: 'openstreetmap', raw: { osm_type: 'w', osm_id: osmId, ...raw } },
});
const cafe = branch('cafe', 607675069, 'Tim Hortons', '2 East Broad Street', 'catering.cafe');
const restaurant = branch('restaurant', 617454222, 'Cinco', '1 South High Street', 'catering.restaurant');
const compare = (candidates: PlaceCandidate[], registry?: string) => compareVenues(area, candidates, query, { version: 'fixture', privateSpending: [] }, emptySummary(), now, registry);

test('sparse Columbus receipt evidence reproduces both unresolved listings without verifying address, cost or availability', async () => {
  const provider = new GeoapifyProvider('fixture-unused', async () => Response.json({ features: [cafe, restaurant].map(properties => ({ properties })) }), () => now);
  const { candidates } = await provider.searchResolved(area, query, signal);
  const result = compare(candidates);
  assert.deepEqual(new Set(result.options.map(({ candidate }) => candidate.name)), new Set(['Tim Hortons', 'Cinco']));
  for (const option of result.options) {
    assert.equal(option.status, 'needs-checking');
    assert.equal(option.candidate.price.amount, null);
    assert.equal(option.candidate.hours.kind, 'unknown');
    assert.equal(placeEvidence(option.candidate).addressNeedsChecking, true);
  }
  assert.equal(result.recommendedId, undefined);
  assert.equal(provider.httpRequests, 1);
});

test('same-object detail evidence withholds explicit closure and a conflicting numbered street address', async () => {
  const updated = branch(restaurant.place_id, 617454222, restaurant.name, '10 West Broad Street', 'catering.restaurant', { fee: 'yes', charge: '5 USD/person' });
  const provider = new GeoapifyProvider('fixture-unused', async input => {
    const url = new URL(String(input));
    if (!url.pathname.includes('place-details')) return Response.json({ features: [cafe, restaurant].map(properties => ({ properties })) });
    const properties = url.searchParams.get('osm_id') === '607675069' ? { ...cafe, opening_hours: 'off' } : updated;
    return Response.json({ features: [{ properties: { ...properties, feature_type: 'details', website: 'https://example.invalid/branch' } }] });
  }, () => now);
  const { candidates } = await provider.searchResolved(area, query, signal);
  const [closed, moved] = await Promise.all(candidates.map(candidate => provider.enrichListing(candidate, signal)));
  assert.equal(closed.listing?.issue, 'reported-closed');
  assert.equal(moved.listing?.issue, 'branch-conflict');
  assert.equal(moved.address, restaurant.formatted, 'A different branch must go through discovery as a new candidate');
  assert.equal(moved.listing?.website, undefined);
  assert.equal(moved.price.amount, null);
  assert.deepEqual(compare([closed, moved]).options, []);
  const historicalOptions = compare(candidates);
  assert.deepEqual(venueRouteTargets({ ...historicalOptions, options: historicalOptions.options.map(option => ({ ...option, candidate: option.candidate.id === closed.id ? closed : moved })) }), []);
  assert.equal(provider.httpRequests, 3);
});

test('matched normalized hours and website are listing hints and disagreements with raw tags stay unresolved', async () => {
  let raw: Record<string, unknown> = {};
  const base = branch('gallery', 12345, 'Synthetic Gallery', '34 East Broad Street', 'entertainment.culture.gallery');
  const run = async () => {
    const provider = new GeoapifyProvider('fixture-unused', async input => Response.json({ features: [{ properties: String(input).includes('place-details') ? {
      ...base, feature_type: 'details', opening_hours: 'Mo-Fr 10:00-17:00', website: 'https://example.invalid/branches/gallery',
      datasource: { ...base.datasource, raw: { ...base.datasource.raw, ...raw } },
    } : base }] }), () => now);
    const { candidates } = await provider.searchResolved(area, query, signal);
    return provider.enrichListing(candidates[0], signal);
  };
  const matched = await run();
  assert.equal(matched.hours.kind, 'regular');
  assert.equal(matched.listing?.website, 'https://example.invalid/branches/gallery');
  assert.equal(placeEvidence(matched).official, null);
  assert.equal(compare([matched]).options[0].status, 'needs-checking');
  raw = { opening_hours: 'Sa 11:00-17:00', website: 'https://example.invalid/different-branch' };
  const conflict = await run();
  assert.equal(conflict.hours.kind, 'unknown');
  assert.equal(conflict.listing?.website, undefined);
  assert.deepEqual(new Set(conflict.listing?.conflicts), new Set(['hours', 'website']));
});

test('reviewed branch closure or relocation is matched and time-bounded without hardcoding any venue', async () => {
  const provider = new GeoapifyProvider('fixture-unused', async () => Response.json({ features: [{ properties: cafe }] }), () => now);
  const { candidates: [candidate] } = await provider.searchResolved(area, query, signal);
  const registry = (status: string, patch = {}) => JSON.stringify([{
    id: candidate.id, name: candidate.name, address: candidate.address, lat: candidate.lat, lon: candidate.lon,
    operating: { status, checkedOn: '2026-12-31', url: 'https://example.invalid/branch-status', ...patch },
  }]);
  assert.equal(knownVenueClosure(candidate, query, now, registry('closed')), true);
  assert.deepEqual(compare([candidate], registry('relocated')).options, []);
  assert.equal(knownVenueClosure({ ...candidate, address: 'A different branch' }, query, now, registry('closed')), false);
  assert.equal(knownVenueClosure(candidate, query, now, registry('closed', { checkedOn: '2026-12-21' })), false);
  assert.equal(knownVenueClosure(candidate, query, now, registry('closed', { reviewOn: '2028-01-01' })), false);
  assert.equal(knownVenueClosure(candidate, query, now, registry('closed', { url: 'https://example.invalid/status?token=redacted' })), false);
});

test('supported Columbus closure and relocation block only the obsolete listing through the review date', async () => {
  const rows = [cafe, restaurant].map(fixture => {
    const record = reviewedVenueSources.find(row => row.name === fixture.name)!;
    return { ...fixture, place_id: record.id, lat: record.lat, lon: record.lon };
  });
  const provider = new GeoapifyProvider('fixture-unused', async () => Response.json({ features: rows.map(properties => ({ properties })) }), () => now);
  const { candidates } = await provider.searchResolved(area, query, signal);
  const prior = compare(candidates, '[]');
  const registry = JSON.stringify(reviewedVenueSources);
  assert.equal(prior.options.length, 2);
  assert.deepEqual(compare(candidates, registry).options, []);
  for (const candidate of candidates) {
    assert.equal(knownVenueClosure(candidate, query, Date.parse('2027-01-15T18:00:00Z'), registry), true);
    assert.equal(knownVenueClosure(candidate, query, Date.parse('2027-04-01T00:00:00Z'), registry), false);
    const nextBranch = { ...candidate, id: 'separate-branch', address: candidate.name === 'Cinco' ? '10 West Broad Street, Columbus, OH' : '200 West Nationwide Boulevard, Columbus, OH' };
    assert.equal(knownVenueClosure(nextBranch, query, now, registry), false);
  }
  const projected = reviewVenueAvailability(prior, now);
  assert.ok(projected.options.every((option, i) => option.status === 'does-not-fit' && option.candidate.address === prior.options[i].candidate.address));
  assert.ok(prior.options.every(option => option.status === 'needs-checking'));
  const confirmed = { ...prior, selected: prior.options[0].candidate.id };
  assert.equal(reviewVenueAvailability(confirmed, now), confirmed);
});

test('lifecycle tags exclude only an inactive venue use and a recurring day off stays unverified', async () => {
  const rows = [
    branch('closed-cafe', 101, 'Synthetic Closed Cafe', '10 First Street', 'catering.cafe', { 'disused:amenity': 'cafe' }),
    branch('museum', 102, 'Synthetic Active Museum', '12 First Street', 'entertainment.museum', { 'was:amenity': 'cafe', tourism: 'museum' }),
    branch('restaurant', 103, 'Synthetic Active Restaurant', '14 First Street', 'catering.restaurant', { 'was:amenity': 'cafe', amenity: 'restaurant' }),
    branch('weekly-cafe', 104, 'Synthetic Weekday Cafe', '16 First Street', 'catering.cafe', { amenity:'cafe', opening_hours: 'Mo-Th 09:00-16:00; Fr off' }),
    branch('outdated-cafe', 105, 'Synthetic Unchecked Cafe', '18 First Street', 'catering.cafe', { old_name: 'Earlier name', end_date: '2024', amenity: 'cafe' }),
  ];
  const provider = new GeoapifyProvider('fixture-unused', async () => Response.json({ features: rows.map(properties => ({ properties })) }), () => now);
  const { candidates } = await provider.searchResolved(area, query, signal);
  assert.deepEqual(candidates.filter(candidate => candidate.listing?.issue).map(candidate => candidate.id), ['closed-cafe']);
  assert.equal(candidates.find(candidate => candidate.id === 'weekly-cafe')?.hours.kind, 'regular');
  assert.ok(compare(candidates).options.every(option => option.candidate.id !== 'closed-cafe' && option.status === 'needs-checking'));
});

test('discovery deduplicates typed OSM identities across batches and withholds a conflicting duplicate', async () => {
  const museum = branch('first-id', 301, '7 Synthetic Venue', '10 North Main Street', 'entertainment.museum');
  const cafe = branch('second-id', 301, '7 Synthetic Venue', '10 N Main St Suite 3', 'catering.cafe');
  const other = branch('other-node', 301, 'Synthetic Other Branch', '15 South Main Street', 'catering.cafe', { osm_type: 'n' });
  let row = cafe;
  const provider = new GeoapifyProvider('fixture-unused', async input => {
    const url = new URL(String(input));
    const rows = url.searchParams.get('categories') === 'entertainment.museum' ? [museum] : [row, other];
    return Response.json({ features: rows.map(properties => ({ properties })) });
  }, () => now);
  const run = () => provider.searchResolved(area, query, signal, ['museum', 'cafe']);
  const stable = await run();
  assert.deepEqual(stable.candidates.map(candidate => candidate.id), ['first-id', 'other-node']);
  assert.ok(stable.candidates.every(candidate => !candidate.listing?.issue));
  row = { ...cafe, formatted: '7 Synthetic Venue, 84 West Street, Columbus, OH 43215' };
  const conflicting = await run();
  assert.equal(conflicting.candidates[0].listing?.issue, 'branch-conflict');
  assert.deepEqual(compare(conflicting.candidates).options.map(option => option.candidate.id), ['other-node']);
  assert.equal(provider.httpRequests, 4);
});
