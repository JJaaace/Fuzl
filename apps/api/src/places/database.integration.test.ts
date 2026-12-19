import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID, randomBytes } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { OrganizerStore } from '../accounts/store.js';
import { GuestStore } from '../guests/store.js';
import { PlaceStore } from './store.js';
import { createApp } from '../app.js';
import { demoPlaceSummary, demoPlaceQuery, listingKey, emptySelection } from '@fuzl/planning';
import type { PlaceResults, PlaceSearch } from '@fuzl/planning';
const enabled = process.env.FUZL_DISPOSABLE_DATABASE === 'owned-by-test-runner' && !!process.env.FUZL_TEST_DATABASE_URL;
test('Section 7A owned venue search with real private answers on disposable PostgreSQL', { skip: !enabled }, async t => {
  const url = process.env.FUZL_TEST_DATABASE_URL!; assert.equal(new URL(url).hostname, '127.0.0.1');
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }, { schema: 'fuzl' }), log: [] });
  t.after(() => db.$disconnect());
  const owner = randomUUID(), other = randomUUID(), organizer = new OrganizerStore(db), guests = new GuestStore(db);
  const group = await organizer.createGroup(owner, { name: 'Places synthetic owner', aliases: [] });
  const summary = demoPlaceSummary(); summary.participants = [{ id: 'synthetic-planner', name: 'Synthetic planner' }];
  summary.facts.push({ id: 'known-availability', kind: 'schedule', subject: { kind: 'participant', participantId: 'synthetic-planner' }, status: 'confirmed', strength: 'firm', sourceIds: [], description: 'Explicit availability for this test', exactDate: '2026-11-14', startTime: '15:00', endTime: '17:00' });
  const saved = await organizer.createSession(owner, group.id, { title: 'Places synthetic session', summaryVersion: 1, origin: 'manual', provenance: [], summary });
  const budgetQuestion = randomUUID();
  const invite = await guests.createInvite(owner, saved.id, { approved: true, title: 'Synthetic private spending', questions: [{ id: budgetQuestion, text: 'Private spending limit?', type: 'budget', required: false }], replace: false, days: 1, sessionRevision: 1 });
  await guests.submit(invite.token, { submissionId: randomUUID(), editToken: randomBytes(32).toString('base64url'), payload: { alias: 'PRIVATE respondent name', answers: [{ questionId: budgetQuestion, kind: 'budget', state: 'known', amount: 0.17, currency: 'USD', visibility: 'private' }] } });
  const store = new PlaceStore(db);
  // Keep fractional timestamp digits from colliding with the private-amount
  // canary below. The exact amount/name assertions remain unchanged.
  const server = createApp({ accounts: { verify: async token => token === 'synthetic-owner-bearer' ? owner : other, places: { store: () => store, now: () => Date.parse('2026-12-18T12:00:00Z') } } }).listen(0, '127.0.0.1');
  await new Promise<void>(r => server.once('listening', r)); t.after(() => new Promise<void>(r => server.close(() => r())));
  const endpoint = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}/api/private/sessions/${saved.id}/places/search`;
  const payload: PlaceSearch = { mode: 'demo', summary: saved.payload.summary, query: demoPlaceQuery, sessionRevision: 1, manual: [] };
  const call = (body = payload, token = 'synthetic-owner-bearer') => fetch(endpoint, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  await t.test('owner search evaluates private feasibility without returning exact private data', async () => {
    const result = await call(); assert.equal(result.status, 200);
    const data = await result.json() as PlaceResults;
    assert.equal(data.mode, 'demo'); assert.equal(data.verified.length, 1);
    assert.ok(data.verified[0].checks.some(c => c.kind === 'private-budget'));
    assert.ok(!JSON.stringify(data).includes('0.17') && !JSON.stringify(data).includes('PRIVATE respondent name'));
    const withPrice = structuredClone(payload);
    withPrice.manual = [{ name: 'Synthetic one dollar', sourceUrl: 'https://example.com/one-dollar', address: null, category: 'park', lat: 40.0017, lon: -83.0197, price: { amount: 1, currency: 'USD', basis: 'per-person', coverage: 'total' }, hours: { kind: 'unknown', text: null, date: null, start: null, end: null, timeZone: null, closed: false } }];
    const changed = await (await call(withPrice)).json() as PlaceResults;
    assert.ok(changed.promising.find(r => r.candidate.name === 'Synthetic one dollar')?.checks.some(c => c.kind === 'private-budget' && c.status === 'needs-checking'), 'a manual price without a confirmed address remains unresolved');
    const walk = data.verified[0].candidate;
    const priced = await fetch(endpoint.replace('/search', '/evaluate'), { method: 'POST', headers: { Authorization: 'Bearer synthetic-owner-bearer', 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, searchId: data.searchId, corrections: [{ candidateId: walk.id, candidateSource: walk.source, listingKey: listingKey(walk), selected: { ...emptySelection(), price: 'checked-price' }, claims: [{ id: 'checked-price', field: 'price', addressId: 'listing-address', value: { amount: 1, currency: 'USD', basis: 'per-person', coverage: 'total' }, source: { kind: 'official-page', url: 'https://example.com/price', checkedOn: '2026-11-07', verifiedForVenue: true } }] }] }) });
    assert.equal(priced.status, 200);
    const checked = await priced.json() as PlaceResults;
    assert.ok(checked.excluded.find(r => r.candidate.id === walk.id)?.checks.some(c => c.kind === 'private-budget' && c.status === 'does-not-fit'));
    assert.ok(!JSON.stringify(checked).includes('0.17'));

  });
  await t.test('evidence recheck uses an owner/session-scoped snapshot, preserves sources and refuses stale private limits', async () => {
    const data = await (await call()).json() as PlaceResults;
    assert.ok(data.searchId);
    const c = data.verified[0].candidate;
    const correction = { candidateId: c.id, candidateSource: c.source, listingKey: listingKey(c), claims: [{ id: 'checked-address', field: 'address', value: { address: 'Synthetic confirmed address', city: 'Columbus', state: 'OH', lat: null, lon: null, timeZone: null }, source: { kind: 'official-page', url: 'https://example.com/venue', checkedOn: '2026-11-07', verifiedForVenue: true } }], selected: { ...emptySelection(), address: 'checked-address' }, confirmedOn: '2026-11-07' };
    const body = { ...payload, searchId: data.searchId, corrections: [correction] };
    const recheck = (value = body, token = 'synthetic-owner-bearer') => fetch(endpoint.replace('/search', '/evaluate'), { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
    const response = await recheck(); assert.equal(response.status, 200);
    const evaluated = await response.json() as PlaceResults;
    const card = evaluated.promising.find(r => r.candidate.id === c.id)!;
    assert.equal(card.effectiveAddress, 'Synthetic confirmed address'); assert.equal(card.distanceKm, null);
    assert.equal(card.candidate.evidence!.claims.find(c => c.id === 'checked-address')!.source.checkedOn, '2026-11-07');
    assert.ok(!JSON.stringify(evaluated).includes('0.17') && !JSON.stringify(evaluated).includes('PRIVATE respondent'));
    assert.equal((await recheck(body, 'synthetic-other-bearer')).status, 404);
    assert.equal((await recheck({ ...body, searchId: randomUUID() })).status, 410);
    assert.equal((await recheck({ ...body, query: { ...body.query, area: '02108' } })).status, 409);
    await db.guestPrivateAnswer.updateMany({ where: { response: { invite: { sessionId: saved.id } } }, data: { amount: .19 } });
    assert.equal((await recheck()).status, 409);
  });
  await t.test('cross-owner IDs, missing bearer, stale summary and deleting a session deny access', async () => {
    assert.equal((await call(payload, 'synthetic-other-bearer')).status, 404);
    assert.equal((await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })).status, 401);
    assert.equal((await call({ ...payload, sessionRevision: 99 })).status, 409);
    await organizer.deleteGroup(owner, group.id);
    assert.equal((await call()).status, 404);
    assert.equal(await db.guestPrivateAnswer.count({ where: { response: { invite: { sessionId: saved.id } } } }), 0);
  });
});
