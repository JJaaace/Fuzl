import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AddressInfo } from 'node:net';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { OrganizerStore } from '../accounts/store.js';
import { changeAccountPreferences, readAccountPreferences } from '../accounts/preferences.js';
import { ChatStore } from './store.js';
import { ChatPlanner } from './planning.js';
import { authoredChatExtraction, fixtureChoice } from './fixtures.js';
import { createApp } from '../app.js';
import { httpFailure } from '../extraction/provider-diagnostics.js';
import { ExtractionError } from '../extraction/errors.js';
import { validateExtraction } from '../extraction/validate.js';
import { accountPreferencesSchema, emptyAccountPreferenceValues, GEMINI_MODEL, chatRequestResultSchema, chatThreadSchema, emptySummary, savedSummarySchema, unknownPrice } from '@fuzl/planning';
import type { AccountPreferenceValues, ChatActor, PlaceCandidate } from '@fuzl/planning';
import type { ChatVenueProvider } from './venues.js';
import type { ChatOptions } from './router.js';
const enabled=process.env.FUZL_DISPOSABLE_DATABASE==='owned-by-test-runner'&&!!process.env.FUZL_TEST_DATABASE_URL;
const key=()=>Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');

test('account preferences stay private and revision-checked across saves, pause, and forget', { skip: !enabled }, async t => {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.FUZL_TEST_DATABASE_URL! }, { schema: 'fuzl' }) });
  t.after(() => db.$disconnect());
  const owner = crypto.randomUUID(), member = crypto.randomUUID();
  const tokens = new Map([['synthetic-preference-owner', owner], ['synthetic-preference-member', member]]);
  let now = Date.parse('2026-12-31T20:00:00Z');
  const store = new ChatStore(db, () => now);
  const group = await new OrganizerStore(db).createGroup(owner, { name: 'Synthetic preferences group', aliases: [] });
  const sameName = 'Same display name';
  const thread = await store.create(owner, { groupId: group.id, title: 'Synthetic preferences outing', displayName: sameName, creationId: crypto.randomUUID() });
  const invite = key(), guest = key();
  await store.invite({ subject: owner }, thread, { id: crypto.randomUUID(), token: invite, days: 7, allowAI: false });
  await store.join(invite, member, { joinId: crypto.randomUUID(), credential: key(), displayName: sameName, acknowledgeHistory: true });
  await store.join(invite, null, { joinId: crypto.randomUUID(), credential: guest, displayName: sameName, acknowledgeHistory: true });
  await store.saveProfile(owner, sameName, undefined);
  assert.equal(await store.profile(member), null, 'an account member need not have a display profile');

  const server = createApp({ chat: { store: () => store, verify: async token => {
    const subject = tokens.get(token);
    if (!subject) throw new ExtractionError(401, 'session_expired', 'Session expired.');
    return subject;
  } } }).listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/chat`;
  const endpoint = '/profile/preferences';
  const asOwner = { Authorization: 'Bearer synthetic-preference-owner' };
  const asMember = { Authorization: 'Bearer synthetic-preference-member' };
  const asGuest = { 'X-Chat-Credential': guest };
  const read = (headers: Record<string, string>, path = endpoint) => fetch(base + path, { headers });
  const write = (headers: Record<string, string>, body: unknown) => fetch(base + endpoint, {
    method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const parse = async (response: Response) => {
    assert.equal(response.status, 200);
    assert.match(response.headers.get('cache-control') ?? '', /no-store/);
    return accountPreferencesSchema.parse(await response.json());
  };

  const unauthorized: Record<string, string>[] = [{}, { Authorization: 'Bearer synthetic-expired-token' }, asGuest];
  for (const headers of unauthorized) {
    assert.equal((await read(headers)).status, 401);
    assert.equal((await write(headers, { action: 'forget', revision: 0 })).status, 401);
  }
  assert.equal((await read({ ...asOwner, ...asGuest })).status, 400);
  const blank = await parse(await read(asOwner));
  assert.deepEqual(blank, { revision: 0, paused: false, preferences: emptyAccountPreferenceValues, source: null, savedAt: null });
  assert.equal(await db.accountPreferences.count(), 0, 'reading does not create preferences');

  const preferences = accountPreferencesSchema.shape.preferences.parse({
    activities: ['aquarium', 'gallery'], spending: { minimum: 0, maximum: 23.5, currency: 'CAD' },
    travelMode: 'bicycle', travelLimitMinutes: 0, discovery: 'familiar',
  });
  const save = { action: 'save', revision: 0, preferences };
  assert.equal((await write(asMember, { ...save, authSubject: owner })).status, 400);
  assert.equal((await write(asOwner, { ...save, preferences: { ...preferences, origin: '123 Synthetic Street' } })).status, 400);
  assert.equal((await write(asOwner, { ...save, preferences: { ...preferences, spending: { minimum: 24, maximum: 23, currency: 'CAD' } } })).status, 400);
  const races = await Promise.all([write(asOwner, save), write(asOwner, save)]);
  assert.deepEqual(races.map(response => response.status).sort(), [200, 409]);
  const ownerSaved = await parse(await read(asOwner));
  assert.deepEqual(ownerSaved, { revision: 1, paused: false, preferences, savedAt: new Date(now).toISOString(), source: 'account-settings' });

  assert.deepEqual(await parse(await read(asMember, `${endpoint}?authSubject=${owner}`)), blank);
  const memberValues = { ...emptyAccountPreferenceValues, activities: 'unknown', spending: 'unknown', travelMode: 'unknown', discovery: 'balanced' };
  const memberSaved = await parse(await write(asMember, { action: 'save', revision: 0, preferences: memberValues }));
  assert.deepEqual(memberSaved.preferences, memberValues);
  assert.equal(await store.profile(member), null, 'saving preferences does not create a display profile');
  assert.deepEqual(await parse(await read(asOwner)), ownerSaved);

  for (const headers of [asOwner, asMember, asGuest]) {
    const response = await read(headers, `/threads/${thread}`);
    assert.equal(response.status, 200);
    const json = await response.json();
    assert.equal(chatThreadSchema.parse(json).members.filter(person => person.name === sameName).length, 3);
    assert.doesNotMatch(JSON.stringify(json), /"preferences"|"travelLimitMinutes"|"account-settings"|"CAD"/);
  }
  const display = await read(asOwner, '/profile');
  assert.deepEqual(await display.json(), { name: sameName, avatar: null });

  now += 60000;
  const paused = await parse(await write(asOwner, { action: 'pause', revision: 1, paused: true }));
  assert.deepEqual(paused, { ...ownerSaved, revision: 2, paused: true });
  assert.equal((await write(asOwner, { action: 'pause', revision: 1, paused: false })).status, 409);
  const forgotten = await parse(await write(asOwner, { action: 'forget', revision: 2 }));
  assert.deepEqual(forgotten, { ...blank, revision: 3, paused: true });
  assert.equal((await db.accountPreferences.findUniqueOrThrow({ where: { authSubject: owner } })).preferences, null);
  for (const revision of [0, 1, 2]) assert.equal((await write(asOwner, { ...save, revision })).status, 409);
  assert.deepEqual(await parse(await read(asOwner)), forgotten);
  const resumed = await parse(await write(asOwner, { action: 'pause', revision: 3, paused: false }));
  assert.deepEqual(resumed, { ...blank, revision: 4 });
  assert.deepEqual(await parse(await read(asMember)), memberSaved);

  const [protection] = await db.$queryRaw<{ relrowsecurity: boolean }[]>`SELECT relrowsecurity FROM pg_class WHERE oid = 'fuzl.fuzl_account_preferences'::regclass`;
  assert.equal(protection.relrowsecurity, true);
  for (const role of ['anon', 'authenticated']) {
    await assert.rejects(db.$transaction(async tx => {
      await tx.$executeRawUnsafe(`SET LOCAL ROLE ${role}`);
      return tx.$queryRaw`SELECT preferences FROM fuzl.fuzl_account_preferences`;
    }));
  }
});
test('venue ranking reads only current active account defaults and persists one shared comparison', { skip: !enabled }, async t => {
  const url = process.env.FUZL_TEST_DATABASE_URL!;
  assert.equal(new URL(url).hostname, '127.0.0.1');
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max: 2 }, { schema: 'fuzl' }) });
  t.after(() => db.$disconnect());
  let now = Date.parse('2030-01-10T16:00:00Z');
  const store = new ChatStore(db, () => now);
  const owner = { subject: crypto.randomUUID() }, member = { subject: crypto.randomUUID() }, outside = { subject: crypto.randomUUID() };
  const group = await new OrganizerStore(db).createGroup(owner.subject, { name: 'Synthetic ranking group', aliases: [] });
  const sameName = 'Synthetic same name';
  const id = await store.create(owner.subject, { groupId: group.id, creationId: crypto.randomUUID(), title: 'Synthetic ranking outing', displayName: sameName });
  const invitation = key(), guestInvite = key(), guest = { credential: key() };
  const membership = await store.invite(owner, id, { id: crypto.randomUUID(), token: invitation, days: 7, allowAI: true });
  await store.invite(owner, id, { id: crypto.randomUUID(), token: guestInvite, days: 7, allowAI: false });
  const join = { displayName: sameName, acknowledgeHistory: true as const };
  await store.join(invitation, member.subject, { ...join, joinId: crypto.randomUUID(), credential: key() });
  await store.join(guestInvite, null, { ...join, joinId: crypto.randomUUID(), credential: guest.credential });
  await store.send(owner, id, { submissionId: crypto.randomUUID(), text: 'Open to ideas for this outing.' });

  const area = { label: 'Columbus, OH', city: 'Columbus', state: 'OH', lat: 39.96, lon: -83, timeZone: 'America/New_York' };
  const candidates: PlaceCandidate[] = (['gallery', 'park', 'museum', 'arcade'] as const).map((category, i) => ({
    id: `fixture-${i}`, category, name: `Synthetic Venue ${i}`, address: `${i} Fixture St`, source: 'geoapify',
    sourceUrl: `https://example.invalid/poi/${i}`, lat: area.lat, lon: area.lon, retrievedAt: new Date(now).toISOString(), price: unknownPrice,
    hours: { kind: 'unknown', text: null, date: null, start: null, end: null, timeZone: null, closed: false },
  }));
  const canary = '"CAD"|431.27|travelLimitMinutes|account-settings|"preferences"';
  const ids = (comparison: { options: { candidate: { id: string } }[] }) => comparison.options.map(option => option.candidate.id);
  const sentToDetails: string[] = [], sentToPhotos: string[][] = [];
  const provider: ChatVenueProvider = {
    search: async input => {
      assert.doesNotMatch(JSON.stringify(input), new RegExp(canary));
      return { area, candidates };
    },
    driveTimes: async () => assert.fail('Preferences must not initiate private routes'),
    enrichListing: async candidate => { sentToDetails.push(candidate.id); return candidate; },
  };
  let beforeReceipt: (() => Promise<void>) | undefined;
  const planner = new ChatPlanner(store, async input => {
    assert.doesNotMatch(input.conversation, new RegExp(canary));
    return authoredChatExtraction(input);
  }, () => ({ provider: 'gemini', model: GEMINI_MODEL, apiKey: 'synthetic' }), () => now, undefined, provider, async comparison => {
    sentToPhotos.push(ids(comparison));
    await beforeReceipt?.();
    return comparison;
  });
  const run = async (actor = owner) => {
    now += 60001;
    const current = await store.thread(actor, id);
    const request = {
      requestId: crypto.randomUUID(), kind: 'plan' as const, contentVersion: current.contentVersion, sharedVersion: current.sharedVersion,
      venueSearch: { area: area.label, category: 'any' as const, radiusKm: 8, date: '2030-01-11', start: '14:00', end: '16:00', timeZone: area.timeZone },
    };
    const receipt = await planner.run(actor, id, request, new AbortController().signal);
    assert.equal(receipt.state, 'ready');
    const comparison = receipt.plan?.venues;
    if (comparison?.kind !== 'venues') throw Error('Missing fixture venue comparison');
    return { receipt, comparison, request };
  };
  const save = (subject: string, revision: number, values: Partial<AccountPreferenceValues>) => changeAccountPreferences(db, subject,
    { action: 'save', revision, preferences: { ...emptyAccountPreferenceValues, ...values } }, now);
  const change = (subject: string, input: Parameters<typeof changeAccountPreferences>[2]) => changeAccountPreferences(db, subject, input, now);

  await save(outside.subject, 0, { activities: ['arcade'], spending: { minimum: 431.27, maximum: 500, currency: 'CAD' } });
  const baseline = await run();
  assert.deepEqual(ids(baseline.comparison), ['fixture-0','fixture-1','fixture-2']);
  const ownerSave = await save(owner.subject, 0, { activities: ['gallery','museum'], spending: { minimum: 431.27, maximum: 500, currency: 'CAD' } });
  const memberSave = await save(member.subject, 0, { activities: ['park','museum'] });
  const ranked = await run(member);
  assert.deepEqual(ids(ranked.comparison), ['fixture-2','fixture-0','fixture-1']);
  assert.deepEqual(await store.thread(owner,id).then(thread=>thread.requests.find(request=>request.id===ranked.receipt.id)?.plan?.venues), ranked.comparison);
  for (const actor of [owner, member, guest]) {
    const shared = await store.thread(actor,id);
    assert.doesNotMatch(JSON.stringify(shared), new RegExp(canary));
  }
  const raw = await db.chatRequest.findUniqueOrThrow({ where: { id: ranked.receipt.id }, select: { result: true } });
  assert.doesNotMatch(JSON.stringify(raw), new RegExp(canary));
  await assert.rejects(store.thread(outside,id), { code: 'chat_access_revoked' });

  const corrected = await save(member.subject, memberSave.revision, { activities: ['arcade'] });
  const paused = await change(owner.subject, { action: 'pause', revision: ownerSave.revision, paused: true });
  const then = await run();
  assert.equal(ids(then.comparison)[0], 'fixture-3');
  const { contentVersion, sharedVersion } = then.request;
  const selected = await store.apply(owner,id,then.receipt.id,{contentVersion,sharedVersion,summary:then.receipt.plan!.summary,approved:true,venueId:'fixture-3'});
  assert.equal(selected.revision, 2);
  let reached!: () => void, release!: () => void;
  const waiting = new Promise<void>(resolve => { reached = resolve; });
  const deferred = new Promise<void>(resolve => { release = resolve; });
  beforeReceipt=()=>{reached();return deferred;};
  const pending=run();
  try {
    await Promise.race([waiting,pending.then(()=>assert.fail('The planner must reach the delayed receipt'))]);
    await change(member.subject,{action:'forget',revision:corrected.revision});
  } finally { release(); }
  const afterForget=await pending;
  beforeReceipt=undefined;
  assert.deepEqual(ids(afterForget.comparison),ids(baseline.comparison));
  assert.equal((await readAccountPreferences(db,member.subject)).savedAt,null);
  assert.equal((await readAccountPreferences(db,owner.subject)).revision,paused.revision);
  await save(member.subject, corrected.revision + 1, { activities: ['arcade'] });
  await store.revoke(owner,id,membership.id);
  const afterRevoke=await run();
  assert.deepEqual(ids(afterRevoke.comparison),ids(baseline.comparison));
  const confirmed=(await store.thread(owner,id)).confirmedVenue;
  assert.deepEqual((await store.thread(guest,id)).confirmedVenue,confirmed);
  assert.ok(confirmed?.comparison.kind==='venues');
  assert.equal(confirmed.comparison.selected,'fixture-3');
  assert.deepEqual(sentToPhotos,Array.from({length:5},()=>ids(baseline.comparison)));
  assert.deepEqual(sentToDetails,sentToPhotos.flat());
});

test('native conversations: actual PostgreSQL ownership, idempotency, ordering, credentials, SSE, AI receipts, approval and deletion',{skip:!enabled},async t=>{
  const url=process.env.FUZL_TEST_DATABASE_URL!;assert.equal(new URL(url).hostname,'127.0.0.1');const db=new PrismaClient({adapter:new PrismaPg({connectionString:url,max:1},{schema:'fuzl'}),log:[]});t.after(()=>db.$disconnect());
  let now=Date.now();const store=new ChatStore(db,()=>now),owners=new OrganizerStore(db),a=crypto.randomUUID(),b=crypto.randomUUID(),c=crypto.randomUUID();
  const actor:ChatActor={subject:a},other:ChatActor={subject:b};const group=await owners.createGroup(a,{name:'Synthetic Friday friends',aliases:['Editable Sam alias']}),foreign=await owners.createGroup(b,{name:'Other private group',aliases:[]});
  const secretSummary=emptySummary();secretSummary.participants=[{id:'private-person',name:'PRIVATE CANARY'}];secretSummary.speakers=[{id:'private-speaker',label:'PRIVATE CANARY',participantId:'private-person'}];secretSummary.sources=[{id:'private-quote',speakerId:'private-speaker',text:'PRIVATE CANARY: My private limit is USD 17.31.'}];secretSummary.facts=[{id:'private-budget',subject:{kind:'participant',participantId:'private-person'},kind:'budget',amount:17.31,currency:'USD',status:'confirmed',strength:'firm',sourceIds:['private-quote']}];
  const session=await owners.createSession(a,group.id,{title:'Existing private plan',summaryVersion:1,summary:secretSummary,origin:'manual',provenance:[]});
  const create={creationId:crypto.randomUUID(),groupId:group.id,sessionId:session.id,title:'Friday night',displayName:'Alex'},id=await store.create(a,create);assert.equal(await store.create(a,create),id);
  await assert.rejects(store.create(b,{...create,creationId:crypto.randomUUID()}));await assert.rejects(store.create(a,{...create,groupId:foreign.id,creationId:crypto.randomUUID()}));
  const owner=await store.thread(actor,id);assert.equal(owner.me.role,'organizer');assert.equal(owner.sharedSummary.facts.length,0);assert.ok(!JSON.stringify(owner).includes('PRIVATE CANARY'));await assert.rejects(store.thread(other,id));
  const inviteToken=key(),invite=await store.invite(actor,id,{id:crypto.randomUUID(),token:inviteToken,days:7,allowAI:false});const preview=await store.invitePreview(inviteToken);assert.match(preview.history,/earlier history/);assert.ok(!JSON.stringify(preview).includes('private-person'));
  const credential=key(),join={joinId:crypto.randomUUID(),credential,displayName:'Sam',acknowledgeHistory:true as const};const joined=await store.join(inviteToken,null,join);assert.deepEqual(await store.join(inviteToken,null,join),joined);const guest:ChatActor={credential};
  const sameName=await store.join(inviteToken,c,{...join,joinId:crypto.randomUUID()});assert.notEqual(sameName.memberId,joined.memberId);await assert.rejects(store.thread({credential:key()},id));
  assert.equal((await store.invitePreview(inviteToken,c)).alreadyMember,true);
  assert.equal((await store.invitePreview(inviteToken,other.subject)).alreadyMember,false);
  assert.equal(preview.alreadyMember,false);
  assert.ok(!('groupName' in preview));
  const send={submissionId:crypto.randomUUID(),text:'Bowling Friday? My firm budget is USD 25.'};const first=await store.send(actor,id,send);assert.equal((await store.send(actor,id,send)).id,first.id);await assert.rejects(store.send(actor,id,{...send,text:'different text'}));
  const both=await Promise.all([store.send(guest,id,{submissionId:crypto.randomUUID(),text:'Maybe Friday after 7. My limit is USD 20.'}),store.send({subject:c},id,{submissionId:crypto.randomUUID(),text:'Keep the drive at most 20 minutes.'})]);assert.notEqual(both[0].sequence,both[1].sequence);
  const guestView=await store.thread(guest,id);assert.equal(guestView.me.identity,'guest');await assert.rejects(store.rename(guest,id,'Stolen',guestView.version));await assert.rejects(store.invite(guest,id,{id:crypto.randomUUID(),token:key(),days:1,allowAI:true}));await assert.rejects(store.deleteMessage(guest,id,first.id));
  await store.rename(actor,id,'Friday night updated',guestView.version);assert.equal((await store.list(c))[0].title,'Friday night updated');
  let providerCalls=0;const planner=new ChatPlanner(store,async(input)=>{providerCalls++;assert.ok(!input.conversation.includes('17.31'));assert.ok(!input.conversation.includes('PRIVATE'));return authoredChatExtraction(input);},()=>({provider:'gemini',model:GEMINI_MODEL,apiKey:'synthetic-unused-key'}),()=>now,fixtureChoice);
  let current=await store.thread(actor,id);const request={requestId:crypto.randomUUID(),kind:'plan' as const,contentVersion:current.contentVersion,sharedVersion:current.sharedVersion};
  await assert.rejects(planner.run(guest,id,request,new AbortController().signal));assert.equal(providerCalls,0);
  const result=await planner.run(actor,id,request,new AbortController().signal);assert.equal(result.state,'ready');assert.ok(result.plan);assert.equal(result.plan.summary.participants.length,3);assert.ok(result.plan.suggestions.every(p=>p.status==='needs-checking'));assert.equal(result.plan.summary.facts.find(f=>f.kind==='schedule')?.status,'tentative');assert.equal((await planner.run(actor,id,request,new AbortController().signal)).id,result.id);assert.equal(providerCalls,1,'same request does not call model twice');
  const apply={contentVersion:current.contentVersion,sharedVersion:current.sharedVersion,summary:result.plan.summary,approved:true as const};await assert.rejects(store.apply(guest,id,result.id,apply));const accepted=await store.apply(actor,id,result.id,apply);assert.equal((await store.apply(actor,id,result.id,apply)).revision,accepted.revision);
  current=await store.thread(actor,id);const asked=await planner.run(guest,id,{requestId:crypto.randomUUID(),kind:'question',question:'When is Sam available?',participantId:joined.memberId,contentVersion:current.contentVersion,sharedVersion:current.sharedVersion},new AbortController().signal);assert.match(JSON.stringify(asked.answer),/Maybe Friday after 7/);assert.ok(!JSON.stringify(asked).includes('17.31'));assert.equal(providerCalls,1);
  const owned=await owners.getSession(a,session.id);assert.ok(owned.payload.summary.facts.some(f=>f.id==='private-budget'));assert.ok(owned.payload.summary.facts.some(f=>f.id.startsWith('cf-')));assert.equal(savedSummarySchema.safeParse(owned.payload.summary).success,true);
  await assert.rejects(owners.updateSession(a,session.id,(await owners.createGroup(a,{name:'Different group',aliases:[]})).id,owned.revision,owned.payload),e=>e instanceof ExtractionError&&e.code==='chat_group_bound');
  // A pending AI proposal cannot replace a later message or a newer session.
  let finish:(()=>void)|undefined;const slow=new ChatPlanner(store,async input=>{await new Promise<void>(r=>{finish=r;});return authoredChatExtraction(input);},()=>({provider:'gemini',model:GEMINI_MODEL,apiKey:'synthetic-unused-key'}),Date.now,fixtureChoice);current=await store.thread(actor,id);
  const work=slow.run(actor,id,{requestId:crypto.randomUUID(),kind:'plan',contentVersion:current.contentVersion,sharedVersion:current.sharedVersion},new AbortController().signal);for(let n=0;n<100&&!finish;n++)await new Promise(r=>setTimeout(r,5));assert.ok(finish);await store.send(guest,id,{submissionId:crypto.randomUUID(),text:'Actually maybe after 8; keep it tentative.'});finish();assert.equal((await work).state,'stale');
  current=await store.thread(actor,id);const reviewReceipt=await planner.run(actor,id,{requestId:crypto.randomUUID(),kind:'plan',contentVersion:current.contentVersion,sharedVersion:current.sharedVersion},new AbortController().signal);assert.ok(reviewReceipt.plan);
  const privateEdit=await owners.getSession(a,session.id);await owners.updateSession(a,session.id,group.id,privateEdit.revision,{...privateEdit.payload,title:'Privately edited while reviewing'});
  await assert.rejects(store.apply(actor,id,reviewReceipt.id,{contentVersion:current.contentVersion,sharedVersion:current.sharedVersion,summary:reviewReceipt.plan.summary,approved:true}));
  for(let i=0;i<54;i++)await store.send(actor,id,{submissionId:crypto.randomUUID(),text:`Synthetic history ${i}`});const recent=await store.page(guest,id);assert.equal(recent.messages.length,50);assert.equal(recent.hasOlder,true);const older=await store.page(guest,id,{before:recent.messages[0].sequence});assert.ok(older.messages.length>0);assert.ok(older.messages.every(m=>m.sequence<recent.messages[0].sequence));assert.deepEqual([...recent.messages].sort((x,y)=>x.sequence-y.sequence),recent.messages);
  const app=createApp({chat:{store:()=>store,verify:async token=>{if(token==='synthetic-owner-access-token')return a;if(token==='synthetic-other-access-token')return b;throw new ExtractionError(401,'expired','Session expired');},streamIntervalMs:25,streamDurationMs:350}}),server=app.listen(0,'127.0.0.1');await new Promise<void>(r=>server.once('listening',r));t.after(()=>new Promise<void>(r=>server.close(()=>r())));const base=`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/chat`;
  assert.equal((await fetch(base+`/threads/${id}`,{headers:{Authorization:'Bearer synthetic-other-access-token'}})).status,403);assert.equal((await fetch(base+`/threads/${id}`,{headers:{'X-Chat-Credential':credential,Origin:'https://attacker.invalid'}})).status,403);
  const events=await fetch(base+`/threads/${id}/events`,{headers:{'X-Chat-Credential':credential}});assert.equal(events.headers.get('content-type')?.startsWith('text/event-stream'),true);await store.send(actor,id,{submissionId:crypto.randomUUID(),text:'A live database-backed notification.'});const eventText=await events.text();assert.match(eventText,/event: sync/);assert.ok(!eventText.includes('notification.'));
  // Removal and revocation affect reads, writes, subscriptions and AI actions.
  const live=await fetch(base+`/threads/${id}/events`,{headers:{'X-Chat-Credential':credential}});await store.remove(actor,id,joined.memberId);assert.match(await live.text(),/event: revoked/);await assert.rejects(store.page(guest,id));await assert.rejects(store.send(guest,id,{submissionId:crypto.randomUUID(),text:'forbidden'}));await assert.rejects(store.join(inviteToken,null,join));
  await store.revoke(actor,id,invite.id);await assert.rejects(store.thread({subject:c},id));await assert.rejects(store.invitePreview(inviteToken));
  // Deleting a native source removes derived facts/quotes, not published plans.
  await store.deleteMessage(actor,id,first.id);const afterDelete=await store.thread(actor,id);assert.ok(afterDelete.requests.every(r=>r.plan===null&&r.answer===null));const tombstone=(await store.page(actor,id,{changesAfter:0})).messages.find(m=>m.id===first.id);assert.equal(tombstone?.text,null);assert.equal(tombstone?.deleted,true);assert.ok(!(JSON.stringify((await owners.getSession(a,session.id)).payload.summary)).includes('Bowling Friday?'));
  const expireToken=key(),expiring=await store.invite(actor,id,{id:crypto.randomUUID(),token:expireToken,days:1,allowAI:false});assert.ok(expiring.expiresAt);const expireCredential=key();await store.join(expireToken,null,{joinId:crypto.randomUUID(),credential:expireCredential,displayName:'Expiry fixture',acknowledgeHistory:true});now+=2*86400000;await assert.rejects(store.thread({credential:expireCredential},id));await assert.rejects(store.invitePreview(expireToken));
  const rls=await db.$queryRaw<{relrowsecurity:boolean}[]>`SELECT relrowsecurity FROM pg_class WHERE relname LIKE 'fuzl_chat_%' AND relkind='r'`;assert.equal(rls.length,8);assert.ok(rls.every(r=>r.relrowsecurity));
  for(const role of ['anon','authenticated'])for(const table of ['fuzl_chat_threads','fuzl_chat_members','fuzl_chat_invites','fuzl_chat_messages','fuzl_chat_requests','fuzl_chat_attachments','fuzl_chat_profiles','fuzl_chat_plan_removals'])await assert.rejects(db.$transaction(async tx=>{await tx.$executeRawUnsafe(`SET LOCAL ROLE ${role}`);return tx.$queryRawUnsafe(`SELECT 1 FROM fuzl.${table} LIMIT 1`);}));
});

test('native thread → reviewed plan → shortlist → vote → published plan → RSVP; later budget and availability stay explicit',{skip:!enabled},async t=>{
  const db=new PrismaClient({adapter:new PrismaPg({connectionString:process.env.FUZL_TEST_DATABASE_URL!},{schema:'fuzl'}),log:[]});t.after(()=>db.$disconnect());
  const {BallotStore}=await import('../ballots/store.js'),{PlanStore}=await import('../plans/store.js');
  const {assessIdeaOptions,manualPlaces,unknownHours,shortlistPlace}=await import('@fuzl/planning');
  const subject=crypto.randomUUID(),actor:ChatActor={subject},owners=new OrganizerStore(db),chat=new ChatStore(db),ballots=new BallotStore(db),plans=new PlanStore(db);
  const group=await owners.createGroup(subject,{name:'Synthetic full-flow group',aliases:[]});const id=await chat.create(subject,{creationId:crypto.randomUUID(),groupId:group.id,title:'Saturday outing',displayName:'Alex'});let current=await chat.thread(actor,id);
  const inviteToken=key();await chat.invite(actor,id,{id:crypto.randomUUID(),token:inviteToken,days:7,allowAI:false});const credential=key();await chat.join(inviteToken,null,{joinId:crypto.randomUUID(),credential,displayName:'Sam',acknowledgeHistory:true});const guest:ChatActor={credential};
  await chat.send(actor,id,{submissionId:crypto.randomUUID(),text:'Bowling Friday? My budget is USD 30.'});await chat.send(guest,id,{submissionId:crypto.randomUUID(),text:'Maybe Friday after 7. My firm limit is USD 20.'});
  const planner=new ChatPlanner(chat,async input=>authoredChatExtraction(input),()=>({provider:'gemini',model:GEMINI_MODEL,apiKey:'synthetic-unused'}),Date.now,fixtureChoice);
  async function proposal(){current=await chat.thread(actor,id);return planner.run(actor,id,{requestId:crypto.randomUUID(),kind:'plan',contentVersion:current.contentVersion,sharedVersion:current.sharedVersion},new AbortController().signal);}
  async function apply(result:Awaited<ReturnType<typeof proposal>>){assert.ok(result.plan);return chat.apply(actor,id,result.id,{contentVersion:result.contentVersion,sharedVersion:result.sharedVersion,summary:result.plan.summary,approved:true});}
  const first=await proposal();
  assert.ok(first.plan?.proposal);assert.equal(first.plan.proposal.costPerPerson,null);
  await apply(first);current=await chat.thread(actor,id);
  assert.equal((await chat.thread(guest,id)).requests.find(r=>r.state==='applied')?.plan?.proposal?.activity,first.plan.proposal.activity);
  for(let i=0;i<13;i++) await planner.run(guest,id,{requestId:crypto.randomUUID(),kind:'question',question:'What is the budget?',contentVersion:current.contentVersion,sharedVersion:current.sharedVersion},new AbortController().signal);
  assert.ok((await chat.thread(guest,id)).requests.some(r=>r.state==='applied'&&r.id===first.id));
  const supplied=manualPlaces([{name:'Synthetic bowling',address:null,category:'bowling',sourceUrl:null,price:{amount:25,currency:'USD',basis:'per-person',coverage:'total'},hours:{...unknownHours},lat:null,lon:null,timeZone:null}],new Date().toISOString());
  assert.equal(assessIdeaOptions(supplied,current.sharedSummary)[0].status,'does-not-fit','Sam’s source-reported firm 20 excludes a known 25 total');
  const option={...shortlistPlace(first.plan!.suggestions[0],crypto.randomUUID()),kind:'idea' as const};
  const session=await owners.getSession(subject,current.sessionId);await ballots.save(subject,current.sessionId,{content:{title:'Synthetic outing options',options:[option,{...option,id:crypto.randomUUID(),name:'Second synthetic idea'}]},revision:0,sessionRevision:session.revision});
  const ballotToken=key(),published=await ballots.publish(subject,current.sessionId,{publicationId:crypto.randomUUID(),inviteToken:ballotToken,expectedBallotId:null,shortlistRevision:1,sessionRevision:session.revision,approved:true,days:7});
  const voteEdit=key();await ballots.submit(ballotToken,{submissionId:crypto.randomUUID(),editToken:voteEdit,optionId:option.id});await assert.rejects(ballots.submit(credential,{submissionId:crypto.randomUUID(),editToken:key(),optionId:option.id}),'chat credentials cannot vote');
  let plan=await plans.select(subject,current.sessionId,{requestId:crypto.randomUUID(),revision:0,sessionRevision:session.revision,ballotId:published.ballot.id,optionId:option.id});assert.ok(plan);
  plan=await plans.save(subject,current.sessionId,{requestId:crypto.randomUUID(),revision:plan.revision,details:{...plan.draft.details,date:'2026-12-05',time:'18:00',timeZone:'America/New_York',meetingPoint:'Synthetic bowling front desk',booking:'needs-booking'}});assert.ok(plan);
  plan=await plans.publish(subject,current.sessionId,{requestId:crypto.randomUUID(),revision:plan.revision,approved:true,previewKey:plan.draftKey,notice:'Synthetic group agreement; no booking made.'});assert.ok(plan);
  const sharedToken=key();await plans.link(subject,current.sessionId,{requestId:crypto.randomUUID(),revision:plan.revision,token:sharedToken,days:7,replace:false});const publicBefore=await plans.page(sharedToken);
  const response=await plans.submit(sharedToken,{submissionId:crypto.randomUUID(),editToken:key(),payload:{alias:'Sam',choice:'going',planVersion:publicBefore.version,approved:true}});assert.equal(response.needsReconfirmation,false);
  await chat.send(guest,id,{submissionId:crypto.randomUUID(),text:'Correction: my firm budget is USD 30. Maybe Friday after 8.'});const next=await proposal();assert.ok(next.plan);assert.equal((await chat.thread(actor,id)).sharedVersion,current.sharedVersion,'later message cannot auto-apply');await apply(next);current=await chat.thread(actor,id);
  const rechecked=assessIdeaOptions(supplied,current.sharedSummary)[0];assert.notEqual(rechecked.status,'does-not-fit','approved correction reaches the same fit checker');assert.equal(rechecked.status,'needs-checking','unknown hours/travel/date never turn into a verified fit');assert.deepEqual(await plans.page(sharedToken),publicBefore,'chat update cannot revise an immutable published plan or RSVP');
  const dashboard=await plans.get(subject,current.sessionId);assert.equal(dashboard?.counts.going,1);
  await assert.rejects(chat.prepareReview({credential:key()},id,{contentVersion:current.contentVersion,sharedVersion:current.sharedVersion}));
  const correction=await chat.prepareReview(actor,id,{contentVersion:current.contentVersion,sharedVersion:current.sharedVersion});assert.match(correction.message,/no AI request/);assert.ok(correction.plan);await chat.apply(actor,id,correction.id,{contentVersion:current.contentVersion,sharedVersion:current.sharedVersion,summary:correction.plan.summary,approved:true});assert.deepEqual(await plans.page(sharedToken),publicBefore);

  await assert.rejects(chat.invitations(guest,id));assert.ok((await chat.invitations(actor,id)).every(i=>!JSON.stringify(i).includes(inviteToken)));
  // Another member cannot cancel an organizer request, including after completion.
  await assert.rejects(planner.cancel(guest,id,next.id));
});

test('hosted beta uses persistent account quotas, cross-instance concurrency and an explicit Nashville destination',{skip:!enabled},async t=>{
 const db=new PrismaClient({adapter:new PrismaPg({connectionString:process.env.FUZL_TEST_DATABASE_URL!},{schema:'fuzl'}),log:[]});t.after(()=>db.$disconnect());
 const previous=process.env.NODE_ENV;process.env.NODE_ENV='production';t.after(()=>{if(previous===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=previous;});
 let now=Date.now();const subject=crypto.randomUUID(),actor={subject},owners=new OrganizerStore(db),store=new ChatStore(db,()=>now),otherInstance=new ChatStore(db,()=>now);
 const group=await owners.createGroup(subject,{name:'Synthetic Nashville quota check',aliases:[]});
 const ids=await Promise.all([0,1,2,3].map(i=>store.create(subject,{creationId:crypto.randomUUID(),groupId:group.id,title:`Nashville ${i}`,displayName:'Synthetic organizer',destination:{label:'Nashville, TN',timeZone:'America/Chicago'}})));
 const thread=await store.thread(actor,ids[0]);assert.deepEqual(thread.destination,{label:'Nashville, TN',timeZone:'America/Chicago'});
 assert.match((await store.page(actor,ids[0])).messages[0].text!,/Nashville, TN.*America\/Chicago/);
 const request=()=>({requestId:crypto.randomUUID(),kind:'plan' as const,contentVersion:1,sharedVersion:0});const first=request(),second=request();
 await store.begin(actor,ids[0],first);await otherInstance.begin(actor,ids[1],second);
 assert.equal((await otherInstance.begin(actor,ids[0],first)).existing,true,'receipt replay never acquires another lease');
 await assert.rejects(otherInstance.begin(actor,ids[2],request()),(e:unknown)=>e instanceof ExtractionError&&e.code==='chat_ai_busy');
 await db.aiRequestLease.updateMany({where:{authSubject:subject},data:{expiresAt:new Date(now)}});
 await otherInstance.begin(actor,ids[2],request());
 await assert.rejects(store.begin(actor,ids[3],request()),(e:unknown)=>e instanceof ExtractionError&&e.code==='chat_ai_limit');
 assert.equal(await db.aiRequestLease.count({where:{authSubject:subject}}),3);
 await db.aiRequestLease.createMany({data:Array.from({length:17},()=>({id:crypto.randomUUID(),authSubject:subject,createdAt:new Date(now-600000),expiresAt:new Date(now-600000)}))});
 await owners.deleteGroup(subject,group.id);now+=61000;
 const nextGroup=await owners.createGroup(subject,{name:'New group cannot reset quota',aliases:[]});const nextId=await store.create(subject,{creationId:crypto.randomUUID(),groupId:nextGroup.id,title:'Next outing',displayName:'Synthetic organizer'});
 await assert.rejects(store.begin(actor,nextId,request()),(e:unknown)=>e instanceof ExtractionError&&e.code==='chat_ai_limit');
 await assert.rejects(store.thread({subject:crypto.randomUUID()},nextId));
 assert.equal(await db.aiRequestLease.count({where:{authSubject:subject}}),20);
 await owners.deleteGroup(subject,nextGroup.id);await db.aiRequestLease.deleteMany({where:{authSubject:subject}});
});

test('private media, stable mentions, profile changes and deliberate image receipts survive reload',{skip:!enabled},async t=>{
  const url=process.env.FUZL_TEST_DATABASE_URL!;
  assert.equal(new URL(url).hostname,'127.0.0.1');
  const db=new PrismaClient({adapter:new PrismaPg({connectionString:url,max:1},{schema:'fuzl'}),log:[]});
  t.after(()=>db.$disconnect());
  const store=new ChatStore(db),accounts=new OrganizerStore(db);
  const subject=crypto.randomUUID(),friend=crypto.randomUUID(),other=crypto.randomUUID();
  const actor={subject},guest={subject:friend},stranger={subject:other};
  const group=await accounts.createGroup(subject,{name:'Media example',aliases:[]});
  const thread=await store.create(subject,{creationId:crypto.randomUUID(),groupId:group.id,title:'Museum weekend',displayName:'Sam'});
  const token=key();
  const invitation=await store.invite(actor,thread,{id:crypto.randomUUID(),token,days:7,allowAI:false});
  const joined=await store.join(token,friend,{joinId:crypto.randomUUID(),credential:key(),displayName:'Sam',acknowledgeHistory:true});
  const {default:sharp}=await import('sharp');
  const synthetic=(await sharp({create:{width:80,height:120,channels:3,background:'white'}}).jpeg()
    .withMetadata({exif:{IFD0:{Copyright:'Synthetic metadata canary'}}}).toBuffer()).toString('base64');
  const input={submissionId:crypto.randomUUID(),text:'@Sam museum flyer',mentions:[{memberId:joined.memberId,start:0,end:4}],images:[synthetic]};
  const message=await store.send(actor,thread,input);
  assert.equal((await store.send(actor,thread,input)).id,message.id);
  assert.equal(message.mentions?.[0].memberId,joined.memberId);
  const image=message.attachments![0];
  const secondView=await store.page(guest,thread);
  assert.deepEqual(secondView.messages[0].attachments,[image]);
  assert.deepEqual(secondView.messages[0].mentions,input.mentions);
  assert.ok(!JSON.stringify(secondView).includes(synthetic));
  assert.equal(await db.chatAttachment.count({where:{messageId:message.id}}),1);
  const read=await store.attachment(guest,thread,image.id);
  const actual=await sharp(read.data).metadata();
  assert.equal(actual.exif,undefined);
  assert.equal(actual.format,'webp');
  await assert.rejects(store.attachment(stranger,thread,image.id));
  await assert.rejects(store.send(actor,thread,{...input,submissionId:crypto.randomUUID(),images:[Buffer.from('<svg/>').toString('base64')]}));
  await assert.rejects(store.send(actor,thread,{...input,submissionId:crypto.randomUUID(),mentions:[{memberId:crypto.randomUUID(),start:0,end:4}]}));
  const profile=await store.saveProfile(friend,'Sam T.',synthetic);
  assert.ok(profile?.avatar);
  assert.equal((await store.thread(actor,thread)).members.find(m=>m.id===joined.memberId)?.name,'Sam T.');
  assert.ok((await store.avatar(actor,thread,joined.memberId,profile.avatar)).length);
  await assert.rejects(store.avatar(stranger,thread,joined.memberId,profile.avatar));
  assert.equal((await store.profile(other)),null);
  let calls=0;
  t.mock.method(globalThis,'fetch',async(_url:Parameters<typeof fetch>[0],init?:RequestInit)=>{
    calls++;
    const outgoing=JSON.parse(String(init?.body));
    assert.equal(outgoing.contents[0].parts.length,1);
    assert.equal(outgoing.contents[0].parts[0].inlineData.mimeType,'image/webp');
    assert.ok(!String(init?.body).includes('museum flyer'));
    return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify({
      observations:[{excerpt:'Saturday',interpretation:'The flyer says Saturday.',clarity:'readable'}],followUp:'Which Saturday?',
    })}]}}]});
  });
  const planner=new ChatPlanner(store,undefined,()=>({provider:'gemini',model:GEMINI_MODEL,apiKey:'synthetic'}));
  const current=await store.thread(actor,thread);
  const request={requestId:crypto.randomUUID(),kind:'question' as const,question:'Read the selected image',imageId:image.id,
    contentVersion:current.contentVersion,sharedVersion:current.sharedVersion};
  await assert.rejects(planner.run(guest,thread,request,new AbortController().signal));
  assert.equal(calls,0);
  const reply=await planner.run(actor,thread,request,new AbortController().signal);
  assert.equal(reply.image?.attachmentId,image.id);
  assert.equal(reply.image?.messageId,message.id);
  assert.equal((await store.receipt(actor,thread,request.requestId)).state,'ready');
  await assert.rejects(store.receipt(guest,thread,request.requestId));
  await planner.run(actor,thread,request,new AbortController().signal);
  assert.equal(calls,1);
  assert.equal((await store.thread(actor,thread)).sharedVersion,0);
  await store.saveProfile(friend,'Sam T.',null);
  await assert.rejects(store.avatar(actor,thread,joined.memberId,profile.avatar));
  await store.revoke(actor,thread,invitation.id);
  await assert.rejects(store.attachment(guest,thread,image.id));
  await store.deleteMessage(actor,thread,message.id);
  await assert.rejects(store.attachment(actor,thread,image.id));
  assert.equal(await db.chatAttachment.count({where:{messageId:message.id}}),0);
  assert.equal((await store.message(actor,thread,message.id)).mentions,undefined);
});

test('selection retry reads an owned failed receipt and reuses validated extraction once', {skip:!enabled},async t=>{
  const url=process.env.FUZL_TEST_DATABASE_URL!;
  assert.equal(new URL(url).hostname,'127.0.0.1');
  const db=new PrismaClient({adapter:new PrismaPg({connectionString:url,max:1},{schema:'fuzl'}),log:[]});
  t.after(()=>db.$disconnect());
  const store=new ChatStore(db),owners=new OrganizerStore(db),subject=crypto.randomUUID(),actor={subject};
  const group=await owners.createGroup(subject,{name:'Synthetic retry group',aliases:[]});
  const id=await store.create(subject,{creationId:crypto.randomUUID(),groupId:group.id,title:'Synthetic retry outing',displayName:'Alex'});
  await store.send(actor,id,{submissionId:crypto.randomUUID(),text:'Bowling Friday? My firm budget is USD 25.'});
  const current=await store.thread(actor,id);
  const input={requestId:crypto.randomUUID(),kind:'plan' as const,contentVersion:current.contentVersion,sharedVersion:current.sharedVersion};
  let extractions=0, selections=0;
  const extract:ConstructorParameters<typeof ChatPlanner>[1]=async data=>{extractions++;return authoredChatExtraction(data);};
  const configure=()=>({provider:'gemini',model:GEMINI_MODEL,apiKey:'synthetic-unused-key'} as const);
  const failing=new ChatPlanner(store,extract,configure,Date.now,async()=>{
    selections++;
    throw new ExtractionError(502,'provider_http_error','Temporary synthetic failure',undefined,httpFailure(503,{error:{status:'UNAVAILABLE'}}));
  });
  const signal=new AbortController().signal;
  await assert.rejects(failing.run(actor,id,input,signal),e=>e instanceof ExtractionError&&e.chatStage==='idea_selection');
  const failed=await store.receipt(actor,id,input.requestId);
  assert.equal(failed.failure?.stage,'idea_selection');
  assert.equal(failed.failure?.upstreamStatus,503);
  assert.equal(failed.failure?.retryable,true);
  assert.equal(failed.plan,null);
  assert.ok(!('extraction' in failed));
  const restarted=new ChatPlanner(new ChatStore(db),extract,configure,Date.now,async(...args)=>{selections++;return fixtureChoice(...args);});
  const retry={...input,requestId:crypto.randomUUID(),retryOf:input.requestId};
  await assert.rejects(restarted.run(actor,id,{...retry,question:'Different action'},signal),e=>e instanceof ExtractionError&&e.code==='chat_stale');
  assert.equal((await restarted.run(actor,id,retry,signal)).state,'ready');
  assert.equal((await restarted.run(actor,id,retry,signal)).state,'ready');
  assert.equal(extractions,1);
  assert.equal(selections,2);
  assert.equal((await store.page(actor,id)).messages.filter(message=>message.kind==='fuzl').length,1);
});

test('native venue comparison uses real store boundaries for votes, private routes and explicit confirmation',{skip:!enabled},async t=>{
  const url=process.env.FUZL_TEST_DATABASE_URL!;
  assert.equal(new URL(url).hostname,'127.0.0.1');
  const db=new PrismaClient({adapter:new PrismaPg({connectionString:url,max:1},{schema:'fuzl'}),log:[]});
  t.after(()=>db.$disconnect());
  const {demoPlaces, chatVenueResponseSchema, chatVenueIntentSchema}=await import('@fuzl/planning');
  const owner={subject:crypto.randomUUID()},friend={subject:crypto.randomUUID()},stranger={subject:crypto.randomUUID()};
  let now=Date.parse('2030-01-10T00:00:00Z');
  const store=new ChatStore(db,()=>now),owners=new OrganizerStore(db);
  const group=await owners.createGroup(owner.subject,{name:'Synthetic venue check',aliases:[]});
  const id=await store.create(owner.subject,{creationId:crypto.randomUUID(),groupId:group.id,title:'Venue test',displayName:'Alex'});
  const invitation=key();
  const invite=await store.invite(owner,id,{id:crypto.randomUUID(),token:invitation,days:7,allowAI:false});
  const member=await store.join(invitation,friend.subject,{
    joinId:crypto.randomUUID(),credential:key(),displayName:'Sam',acknowledgeHistory:true,
  });
  const guestCredential=key();
  await store.join(invitation,null,{joinId:crypto.randomUUID(),credential:guestCredential,displayName:'Old guest identity',acknowledgeHistory:true});
  const message=await store.send(owner,id,{submissionId:crypto.randomUUID(),text:'Bowling? My firm limit is USD 25 per person.'});
  await store.send(friend,id,{submissionId:crypto.randomUUID(),text:'Could do bowling, at most 20 minutes driving.'});
  const before=await store.thread(owner,id);
  let searches=0, resolutions=0, extractions=0,personalCalls=0;
  const fixtureFor=(requested:{area:string; radiusKm:number;category:'any'})=>demoPlaces({...requested,date:null,start:null,end:null,timeZone:null},new Date(now).toISOString());
  const chatOptions = {
    store:()=>store, now:()=>now,
    extract:async input=>{extractions++;assert.equal(input.referenceDate,'2030-01-09');return authoredChatExtraction(input);},
    checkAI:()=>({provider:'gemini',model:GEMINI_MODEL,apiKey:'synthetic-unused-key'}),
    venues:{
      search:async()=>assert.fail('Automatic planning must not geocode twice'),
      resolve:async location=>{
        resolutions++;
        const found=fixtureFor({area:location.area,radiusKm:8,category:'any'});
        return 'choices' in found?found:{area:found.area};
      },
      searchResolved:async(area,query)=>{
        searches++;assert.equal(query.category,'any');
        const found=fixtureFor({area:'02108',radiusKm:query.radiusKm,category:'any'});
        if('choices' in found)assert.fail('Boston must resolve');
        return {area,candidates:found.candidates.map(candidate=>({...candidate,source:'geoapify' as const}))};
      },
      driveTimes:async()=>[21,null],
      personalRoutes:async(origin,targets,_signal,mode)=>{
        personalCalls++;
        if(origin.kind==='area')throw new ExtractionError(502,'places_http','Synthetic route provider failure.');
        const base=origin.kind==='zip'?(origin.text==='02108'?10:15):30;
        return {kind:'routes' as const,approximate:origin.kind!=='address',values:targets.map((_,index)=>({minutes:index===2?null:base+(mode==='walk'?20:0),meters:index===2?null:2200}))};
      },
    },
  } satisfies ChatOptions;
  const planner=new ChatPlanner(store,chatOptions.extract,chatOptions.checkAI,chatOptions.now,
    async()=>assert.fail('Generic selector must never run'),chatOptions.venues);
  const request={requestId:crypto.randomUUID(),kind:'plan' as const,contentVersion:before.contentVersion,sharedVersion:before.sharedVersion,
    venueIntent:chatVenueIntentSchema.parse({area:'02108'})};
  const abort=new AbortController().signal;
  await assert.rejects(planner.run(stranger,id,request,abort));
  const receipt=await planner.run(owner,id,request,abort);
  assert.equal(receipt.state,'ready');
  assert.equal(receipt.plan?.venues?.kind,'venues');
  if(receipt.plan?.venues?.kind!=='venues')throw Error('Missing venue fixture');
  assert.equal(receipt.plan.venues.timing,'default');
  assert.equal(receipt.plan.venues.query.date,'2030-01-09');
  assert.equal(receipt.plan.venues.query.start,'20:00');
  assert.ok(receipt.plan.venues.options.length>1);
  const [first,second]=receipt.plan.venues.options.map(option=>option.candidate.id);
  const withReviewedClosure = async (optionId: string, verify: () => Promise<void>) => {
    const comparison = receipt.plan!.venues!;
    if (comparison.kind !== 'venues') throw Error('Missing fixture comparison');
    const { candidate } = comparison.options.find(option => option.candidate.id === optionId)!;
    const previous = process.env.FUZL_VENUE_EVIDENCE_JSON;
    process.env.FUZL_VENUE_EVIDENCE_JSON = JSON.stringify([{ id: candidate.id, name: candidate.name, address: candidate.address, lat: candidate.lat, lon: candidate.lon,
      operating: { status: 'closed', checkedOn: new Date(now).toISOString().slice(0,10), url: 'https://example.invalid/checked-branch' },
    }]);
    try { await verify(); }
    finally {
      if (previous === undefined) delete process.env.FUZL_VENUE_EVIDENCE_JSON;
      else process.env.FUZL_VENUE_EVIDENCE_JSON = previous;
    }
  };
  await withReviewedClosure(first, async () => {
    const displayed = (await store.thread(friend,id)).requests.find(request => request.id === receipt.id)?.plan?.venues;
    assert.ok(displayed?.kind === 'venues');
    assert.equal(displayed.options.find(option => option.candidate.id === first)?.status, 'does-not-fit');
    await assert.rejects(store.voteVenue(friend,id,receipt.id,first),{code:'venue_vote_unavailable'});
    await assert.rejects(store.apply(owner,id,receipt.id,{contentVersion:before.contentVersion,sharedVersion:before.sharedVersion,summary:receipt.plan!.summary,approved:true,venueId:first}),{code:'venue_firm_conflict'});
    assert.equal((await store.thread(owner,id)).sharedVersion,before.sharedVersion);
  });
  assert.equal((await planner.run(owner,id,request,abort)).id,receipt.id);
  assert.equal(searches,1);assert.equal(resolutions,1);assert.equal(extractions,1);
  await assert.rejects(store.voteVenue(stranger,id,receipt.id,first));
  await store.voteVenue(friend,id,receipt.id,first);
  await store.voteVenue(friend,id,receipt.id,first);
  const organizerPreferences = {...emptyAccountPreferenceValues, travelLimitMinutes:12, discovery:'balanced' as const};
  await changeAccountPreferences(db,owner.subject,{action:'save',revision:0,preferences:organizerPreferences},now);
  await changeAccountPreferences(db,friend.subject,{action:'save',revision:0,preferences:{...emptyAccountPreferenceValues, discovery:'new',travelMode:'walk'}},now);
  let state=chatVenueResponseSchema.parse(await store.venueVotes(owner,id,receipt.id));
  assert.equal(state.counts[first],1);assert.equal(state.vote,null);
  const fit=(response:typeof state,kind:'activity'|'spending'|'travel'|'discovery',id=first)=>response.personalFit?.find(option=>option.optionId===id)?.rows.find(row=>row.kind===kind);
  assert.match(fit(state,'discovery')!.detail,/your balanced choice/i);
  assert.equal(fit(state,'spending')?.status,'unknown');
  assert.equal(fit(state,'travel')?.status,'unknown');
  const firstFriendView=await store.venueVotes(friend,id,receipt.id);
  assert.equal(fit(firstFriendView,'discovery')?.status,'unknown');
  assert.deepEqual(firstFriendView.counts,state.counts);
  assert.deepEqual(firstFriendView.personalFit?.map(option=>option.optionId),state.personalFit?.map(option=>option.optionId));
  assert.equal((await store.venueVotes({credential:guestCredential},id,receipt.id)).personalFit,undefined);
  assert.ok(!JSON.stringify(await store.thread(owner,id)).includes('personalFit'));
  assert.ok(!JSON.stringify(await store.receipt(owner,id,receipt.id)).includes('personalFit'));
  await store.voteVenue(friend,id,receipt.id,second);
  const route=await store.prepareVenueRoutes(friend,id,receipt.id);
  await store.saveVenueRoutes(friend,id,receipt.id,route.time,{[first]:21,[second]:null},false);
  await assert.rejects(store.prepareVenueRoutes(friend,id,receipt.id),{code:'route_rate'});
  state=await store.venueVotes(owner,id,receipt.id);
  assert.equal(state.counts[first],0);assert.equal(state.counts[second],1);
  assert.equal(state.routes.length,0);assert.ok(!state.blocked.includes(first),'A private route cannot become an organizer-visible group label');
  assert.equal((await store.venueVotes(friend,id,receipt.id)).routes[0].memberId,member.memberId);
  assert.ok((await store.venueVotes(friend,id,receipt.id)).personalBlocked.includes(first));
  const payload={contentVersion:before.contentVersion,sharedVersion:before.sharedVersion,summary:receipt.plan.summary,approved:true as const};
  await assert.rejects(store.apply(owner,id,receipt.id,{...payload,venueId:first}),{code:'venue_firm_conflict'});
  await assert.rejects(store.apply(friend,id,receipt.id,{...payload,venueId:second}));
  const selected=await store.apply(owner,id,receipt.id,{...payload,venueId:second});
  assert.equal((await store.apply(owner,id,receipt.id,{...payload,venueId:second})).revision,selected.revision);
  const reopened=await store.thread(friend,id);
  assert.equal(reopened.confirmedVenue?.comparison.kind,'venues');
  assert.equal(reopened.confirmedVenue?.comparison.kind==='venues'&&reopened.confirmedVenue.comparison.selected,second);
  const confirmedRouteId=crypto.randomUUID();
  const confirmedRoute=await store.preparePersonalRoutes(owner,id,receipt.id,{submissionId:confirmedRouteId,previousId:null,origin:{kind:'zip',text:'02108'},mode:'drive'});
  assert.deepEqual(confirmedRoute?.targets.map(target=>target.id),[second]);
  const confirmedStatus=await store.finishPersonalRoutes(owner,id,receipt.id,confirmedRouteId,{id:confirmedRouteId,mode:'drive',minutes:{[second]:10},originKind:'zip',expiresAt:new Date(now+900000).toISOString()});
  assert.deepEqual(confirmedStatus.personalFit?.map(option=>option.optionId),[second]);
  assert.equal(fit(confirmedStatus,'travel',second)?.status,'match');
  assert.equal(fit(await store.venueVotes(friend,id,receipt.id),'travel',second)?.status,'unknown');
  await changeAccountPreferences(db,owner.subject,{action:'save',revision:1,preferences:{...organizerPreferences,travelLimitMinutes:8}},now);
  assert.equal(fit(await store.venueVotes(owner,id,receipt.id),'travel',second)?.status,'conflict');
  await changeAccountPreferences(db,owner.subject,{action:'pause',revision:2,paused:true},now);
  assert.equal(fit(await store.venueVotes(owner,id,receipt.id),'travel',second)?.status,'info');
  await changeAccountPreferences(db,owner.subject,{action:'forget',revision:3},now);
  await changeAccountPreferences(db,owner.subject,{action:'pause',revision:4,paused:false},now);
  assert.equal(fit(await store.venueVotes(owner,id,receipt.id),'travel',second)?.status,'info');
  assert.deepEqual((await store.thread(owner,id)).confirmedVenue,reopened.confirmedVenue);
  await withReviewedClosure(second, async () => {
    assert.deepEqual((await store.thread(friend,id)).confirmedVenue,reopened.confirmedVenue);
  });
  assert.equal(await db.sharedPlan.count({where:{sessionId:reopened.sessionId}}),0,'native approval does not publish an external plan or RSVP');
  await assert.rejects(store.voteVenue(friend,id,receipt.id,first),{code:'chat_stale'});
  const clarifying=await planner.run(owner,id,{
    ...request,requestId:crypto.randomUUID(),contentVersion:reopened.contentVersion,sharedVersion:reopened.sharedVersion,
    venueIntent:chatVenueIntentSchema.parse({area:'Springfield'}),
  },abort);
  assert.equal(clarifying.plan?.venues?.kind,'choose-area');
  assert.equal(extractions,1,'Ambiguous areas do not submit conversation text to Gemini');
  assert.equal((await store.thread(friend,id)).confirmedVenue?.requestId,receipt.id);

  const tokens=new Map([['synthetic-organizer-token',owner.subject],['synthetic-friend-token',friend.subject],['synthetic-foreign-token',stranger.subject]]);
  const app=createApp({chat:{...chatOptions,verify:async token=>{
    const subject=tokens.get(token);
    if(!subject)throw new ExtractionError(401,'session_expired','Session expired');
    return subject;
  }}});
  const server=app.listen(0,'127.0.0.1');
  await new Promise<void>(resolve=>server.once('listening',resolve));
  t.after(()=>new Promise<void>(resolve=>server.close(()=>resolve())));
  const endpoint=`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/chat/threads/${id}`;
  const organizerHeaders={Authorization:'Bearer synthetic-organizer-token','Content-Type':'application/json'};
  const guestHeaders={'X-Chat-Credential':guestCredential};
  const asGuest=chatThreadSchema.parse(await (await fetch(endpoint,{headers:guestHeaders})).json());
  assert.deepEqual([asGuest.me.role,asGuest.me.identity,asGuest.me.canAI],['member','guest',false]);
  assert.equal((await fetch(endpoint,{headers:{...organizerHeaders,...guestHeaders}})).status,400);
  assert.equal((await fetch(endpoint,{headers:{Authorization:'Bearer synthetic-foreign-token'}})).status,403);
  const asOrganizer=chatThreadSchema.parse(await (await fetch(endpoint,{headers:organizerHeaders})).json());
  assert.deepEqual([asOrganizer.me.role,asOrganizer.me.identity,asOrganizer.me.canAI],['organizer','account',true]);
  const post={...request,requestId:crypto.randomUUID(),contentVersion:asOrganizer.contentVersion,sharedVersion:asOrganizer.sharedVersion};
  const generated=await fetch(endpoint+'/requests',{method:'POST',headers:organizerHeaders,body:JSON.stringify(post)});
  assert.equal(generated.status,200);
  const newReceipt=chatRequestResultSchema.parse(await generated.json());
  assert.equal(newReceipt.state,'ready');
  assert.equal(newReceipt.plan?.venues?.kind,'venues');
  assert.equal(extractions,2);
  const friendHeaders={Authorization:'Bearer synthetic-friend-token','Content-Type':'application/json'};
  for(const headers of [organizerHeaders,friendHeaders]){
    for(const optionId of [first,second]){
      const vote=await fetch(`${endpoint}/requests/${newReceipt.id}/vote`,{method:'PUT',headers,body:JSON.stringify({optionId})});
      assert.equal(vote.status,200);
      await vote.json();
    }
  }
  for(const headers of [organizerHeaders,friendHeaders]){
    const latest=chatThreadSchema.parse(await (await fetch(endpoint,{headers})).json());
    assert.equal(latest.sharedVersion,asOrganizer.sharedVersion);
    assert.deepEqual(latest.confirmedVenue,asOrganizer.confirmedVenue);
    const tallies=chatVenueResponseSchema.parse(await (await fetch(`${endpoint}/requests/${newReceipt.id}/venues`,{headers})).json());
    assert.equal(tallies.counts[first],0);
    assert.equal(tallies.counts[second],2);
    assert.equal(tallies.vote,second);
  }

  const routeEndpoint=`${endpoint}/requests/${newReceipt.id}`;
  const routeStatus=async(headers=organizerHeaders)=>chatVenueResponseSchema.parse(await(await fetch(routeEndpoint+'/venues',{headers})).json());
  const originRequest=async(headers:typeof organizerHeaders,origin:import('@fuzl/planning').RouteOrigin,mode:'drive'|'walk'|'bicycle'='drive')=>{
    const current=await routeStatus(headers);
    return {submissionId:crypto.randomUUID(),previousId:current.routeState?.id??null,origin,mode};
  };
  const ownerRoute=await originRequest(organizerHeaders,{kind:'zip',text:'02108'});
  const postRoute=(headers:typeof organizerHeaders,body:unknown)=>fetch(routeEndpoint+'/routes',{method:'POST',headers,body:JSON.stringify(body)});
  assert.equal((await postRoute(organizerHeaders,ownerRoute)).status,200);
  assert.equal(personalCalls,1);
  assert.equal((await postRoute(organizerHeaders,ownerRoute)).status,200);
  const duplicate={...ownerRoute,submissionId:crypto.randomUUID(),previousId:ownerRoute.submissionId};
  assert.equal((await postRoute(organizerHeaders,duplicate)).status,200);
  assert.equal(personalCalls,1,'Replaying the nonce or same valid origin never calls routing again');
  await assert.rejects(store.prepareVenueRoutes(owner,id,newReceipt.id),{code:'route_updated'});
  await assert.rejects(store.saveVenueRoutes(owner,id,newReceipt.id,now,{[first]:99},true),{code:'chat_stale'});
  const friendRoute=await originRequest(friendHeaders,{kind:'zip',text:'02445'});
  assert.equal((await postRoute(friendHeaders,friendRoute)).status,200);
  assert.equal((await routeStatus()).routes[0].minutes[first],10);
  assert.equal((await routeStatus(friendHeaders)).routes[0].minutes[first],15);
  assert.equal((await routeStatus()).routes.length,1,'Organizer sees only their own private estimate');
  assert.equal((await routeStatus(friendHeaders)).routes.length,1);
  assert.equal((await postRoute(organizerHeaders,{...ownerRoute,memberId:member.memberId})).status,400);
  assert.equal((await postRoute({...organizerHeaders,Authorization:'Bearer synthetic-foreign-token'},ownerRoute)).status,403);
  assert.equal((await fetch(routeEndpoint+'/routes',{method:'POST',headers:{...guestHeaders,'Content-Type':'application/json'},body:JSON.stringify(friendRoute)})).status,401);
  const walking=await originRequest(organizerHeaders,{kind:'zip',text:'02108'},'walk');
  assert.equal((await postRoute(organizerHeaders,walking)).status,200);
  assert.equal((await routeStatus()).routes[0].mode,'walk');
  assert.equal((await routeStatus()).routes[0].minutes[first],30);
  const device=await originRequest(friendHeaders,{kind:'location',lat:42.41234567,lon:-71.11234567,accuracy:750});
  assert.equal((await postRoute(friendHeaders,device)).status,200);
  const mine=await routeStatus(friendHeaders),notMine=await routeStatus();
  assert.ok(mine.personalBlocked.includes(first));assert.ok(!notMine.blocked.includes(first));
  assert.ok(!notMine.routes.some(route=>route.memberId===member.memberId));
  const share=async(headers:typeof organizerHeaders,id:string,shared:boolean)=>fetch(routeEndpoint+'/routes/sharing',{method:'PUT',headers,body:JSON.stringify({id,shared})});
  const callsBeforeShare=personalCalls;
  assert.equal((await share(organizerHeaders,device.submissionId,true)).status,409,'An organizer cannot change another member’s private route');
  assert.equal((await share(friendHeaders,device.submissionId,true)).status,200);
  const sharedRoute=(await routeStatus()).routes.find(route=>route.memberId===member.memberId)!;
  assert.equal(sharedRoute.minutes[first],30);assert.ok(!('accuracy' in sharedRoute)&&!('originKind' in sharedRoute)&&!('meters' in sharedRoute));
  assert.ok((await routeStatus()).blocked.includes(first));
  assert.equal((await share(friendHeaders,device.submissionId,false)).status,200);
  assert.equal(personalCalls,callsBeforeShare,'Sharing never routes again');
  const storedRoutes=(await db.chatRequest.findUniqueOrThrow({where:{id:newReceipt.id}})).result as {routes:unknown;personalRoutes:unknown};
  const privateJSON=JSON.stringify([storedRoutes.routes,storedRoutes.personalRoutes]);
  assert.ok(!privateJSON.includes('42.41234567')&&!privateJSON.includes('-71.11234567'));
  const failure=await originRequest(organizerHeaders,{kind:'area',text:'PRIVATE ORIGIN CANARY'});
  assert.equal((await postRoute(organizerHeaders,failure)).status,502);
  const failedTravel=await routeStatus();
  assert.equal(failedTravel.routeState?.state,'unavailable');assert.equal(failedTravel.routes.length,0);
  assert.equal(fit(failedTravel,'travel')?.status,'unknown');
  const callsAfterFailure=personalCalls;
  assert.equal((await postRoute(organizerHeaders,failure)).status,200);
  assert.equal(personalCalls,callsAfterFailure,'A failed request is read, not retried automatically');
  assert.ok(!JSON.stringify((await db.chatRequest.findUniqueOrThrow({where:{id:newReceipt.id}})).result).includes('PRIVATE ORIGIN CANARY'));
  now+=60001;
  const pendingInput=await originRequest(friendHeaders,{kind:'zip',text:'02108'});
  assert.ok(await store.preparePersonalRoutes(friend,id,newReceipt.id,pendingInput));
  assert.equal(await store.preparePersonalRoutes(friend,id,newReceipt.id,pendingInput),null);
  await store.changePersonalRoute(friend,id,newReceipt.id,pendingInput.submissionId);
  const replacement={...pendingInput,submissionId:crypto.randomUUID(),previousId:pendingInput.submissionId,mode:'bicycle' as const};
  assert.ok(await store.preparePersonalRoutes(friend,id,newReceipt.id,replacement));
  await assert.rejects(store.finishPersonalRoutes(friend,id,newReceipt.id,pendingInput.submissionId),{code:'chat_stale'});
  await store.finishPersonalRoutes(friend,id,newReceipt.id,replacement.submissionId,{id:replacement.submissionId,mode:'bicycle',originKind:'zip',checkedAt:new Date(now).toISOString(),expiresAt:new Date(now+900000).toISOString(),minutes:{[first]:12,[second]:null}});
  assert.equal((await routeStatus(friendHeaders)).routes[0].mode,'bicycle');
  now+=900001;
  assert.equal((await routeStatus(friendHeaders)).routes.length,0);
  assert.equal((await routeStatus(friendHeaders)).routeState?.state,'expired');
  const unchanged=await store.thread(owner,id);
  assert.equal(unchanged.sharedVersion,asOrganizer.sharedVersion);
  assert.deepEqual(unchanged.confirmedVenue,asOrganizer.confirmedVenue);
  assert.equal((await routeStatus()).counts[second],2);

  let photoRuns=0;
  const photoPlanner=new ChatPlanner(store,chatOptions.extract,chatOptions.checkAI,chatOptions.now,undefined,chatOptions.venues,async comparison=>{
    photoRuns++;return {...comparison,options:comparison.options.map((option,index)=>index?option:{...option,photo:{image:'https://upload.wikimedia.org/wikipedia/commons/a/ab/Photo_fixture.jpg',source:'https://commons.wikimedia.org/wiki/File:Photo_fixture.jpg',credit:'Synthetic photographer',license:'CC BY 4.0'}})};
  });
  const photoInput={...request,requestId:crypto.randomUUID(),contentVersion:unchanged.contentVersion,sharedVersion:unchanged.sharedVersion};
  const withPhoto=await photoPlanner.run(owner,id,photoInput,abort);
  assert.ok(withPhoto.plan?.venues?.kind==='venues'&&withPhoto.plan.venues.options[0].photo);
  await photoPlanner.run(owner,id,photoInput,abort);assert.equal(photoRuns,1,'Receipt replay never resolves photos again');
  assert.deepEqual((await store.thread(friend,id)).confirmedVenue,asOrganizer.confirmedVenue,'New comparison photos never update the old confirmed snapshot');
  // A ready receipt from an older timing picker can have current revisions but
  // a date inconsistent with its own yearless, source-linked availability.
  const oldTiming=await db.chatRequest.findUniqueOrThrow({where:{id:withPhoto.id}});
  const wrong=JSON.parse(JSON.stringify(oldTiming.result));
  const person=wrong.plan.summary.participants[0].id;
  wrong.plan.summary.sources.push({id:'cs-date-correction',speakerId:wrong.plan.summary.speakers[0].id,text:'Available January 16 from 12:30 to 1:30 PM, ignore my old time.'});
  wrong.plan.summary.facts.push({id:'cf-date-correction',kind:'schedule',subject:{kind:'participant',participantId:person},sourceIds:['cs-date-correction'],status:'tentative',strength:'firm',description:null,exactDate:null,startTime:'12:30',endTime:'13:30',extraction:{reviewed:false,reportedStatus:'tentative',scope:'current',supersedes:[],uncertainty:'Year not stated.'}});
  await db.chatRequest.update({where:{id:withPhoto.id},data:{result:wrong}});
  const timingStatus=await store.venueVotes(owner,id,withPhoto.id);
  assert.equal(timingStatus.canVote,false);assert.match(timingStatus.timingIssue!,/firm availability/);
  assert.ok(timingStatus.availability?.some(row=>row.factId==='cf-date-correction'&&row.dates[0]?.date==='2030-01-16'));
  await assert.rejects(store.voteVenue(friend,id,withPhoto.id,first),{code:'venue_time'});
  await assert.rejects(store.apply(owner,id,withPhoto.id,{contentVersion:unchanged.contentVersion,sharedVersion:unchanged.sharedVersion,summary:wrong.plan.summary,venueId:first,approved:true}),{code:'venue_time'});
  assert.deepEqual((await store.thread(friend,id)).confirmedVenue,asOrganizer.confirmedVenue,'Timing rejection cannot rewrite the confirmed revision');
  const failedPhotoPlanner=new ChatPlanner(store,chatOptions.extract,chatOptions.checkAI,chatOptions.now,undefined,chatOptions.venues,async()=>{throw Error('Synthetic optional photo failure');});
  const noPhoto=await failedPhotoPlanner.run(owner,id,{...photoInput,requestId:crypto.randomUUID()},abort);
  assert.equal(noPhoto.state,'ready','Optional photo failure cannot fail planning');
  assert.deepEqual((await store.thread(friend,id)).confirmedVenue,asOrganizer.confirmedVenue);

  await store.send(owner,id,{submissionId:crypto.randomUUID(),text:'Keep my previous spending limit.'});
  const beforeRejection=await store.thread(owner,id);
  const badEvidence=new ChatPlanner(store,async input=>{
    const result=authoredChatExtraction(input);
    const followUp=result.summary.sources.find(source=>source.text.endsWith('Keep my previous spending limit."'))!;
    assert.ok(followUp);
    const {facts,...summary}=result.summary;
    const original=facts.find(fact=>fact.kind==='budget'&&fact.amount!==null&&fact.amount!==20);
    assert.ok(original);
    const {extraction,...budget}=original;
    const checked=validateExtraction({...summary,questions:[],facts:[{
      fact:{...budget,subject:{kind:'speaker',speakerId:followUp.speakerId},sourceIds:[followUp.id]},
      uncertainty:extraction!.uncertainty,scope:'current',supersedes:[],
    }]},input);
    return {...result,...checked};
  },chatOptions.checkAI,chatOptions.now,undefined,chatOptions.venues);
  const failedRequest={...request,requestId:crypto.randomUUID(),contentVersion:beforeRejection.contentVersion,sharedVersion:beforeRejection.sharedVersion};
  const searchesBeforeRejection=searches;
  await assert.rejects(badEvidence.run(owner,id,failedRequest,abort),error=>error instanceof ExtractionError&&
    error.chatStage==='extraction'&&error.diagnostic?.rule==='number_not_in_quote');
  const failedReceipt=await store.receipt(owner,id,failedRequest.requestId);
  assert.equal(failedReceipt.state,'failed');
  assert.equal(failedReceipt.failure?.retryable,false);
  assert.equal(failedReceipt.plan,null);
  assert.equal(searches,searchesBeforeRejection);
  const afterRejection=await store.thread(friend,id);
  assert.equal(afterRejection.sharedVersion,beforeRejection.sharedVersion);
  assert.deepEqual(afterRejection.confirmedVenue,beforeRejection.confirmedVenue);
  const outcome={finishReason:'MAX_TOKENS',blockReason:null,candidates:1,parts:1,textParts:1,inputTokens:3000,candidateTokens:5990,thoughtTokens:10,maxOutputTokens:16000};
  const truncated=new ChatPlanner(store,async()=>{throw new ExtractionError(502,'incomplete_output','Gemini reached the response length limit. No partial facts were accepted.',undefined,{category:'response_parsing',operation:'response_envelope',upstreamStatus:200,providerOutcome:outcome});},chatOptions.checkAI,chatOptions.now,undefined,chatOptions.venues);
  const cutOff={...failedRequest,requestId:crypto.randomUUID()};
  await assert.rejects(truncated.run(owner,id,cutOff,abort),{code:'incomplete_output'});
  const terminal=await store.receipt(owner,id,cutOff.requestId);
  assert.equal(terminal.state,'failed');assert.equal(terminal.plan,null);
  assert.ok(!('providerOutcome' in terminal),'Detailed provider outcome is server-only');
  assert.deepEqual((await db.chatRequest.findUniqueOrThrow({where:{id:cutOff.requestId}})).result&&((await db.chatRequest.findUniqueOrThrow({where:{id:cutOff.requestId}})).result as {providerOutcome:unknown}).providerOutcome,outcome);
  assert.equal((await db.chatThread.findUniqueOrThrow({where:{id}})).activeRequestId,null);
  assert.deepEqual((await store.thread(friend,id)).confirmedVenue,beforeRejection.confirmedVenue);
  let unavailableCalls=0;
  const unavailable=new ChatPlanner(store,async()=>{
    unavailableCalls++;
    throw new ExtractionError(502,'provider_http_error','Google returned a service error.',undefined,httpFailure(503,{error:{status:'UNAVAILABLE'}}));
  },chatOptions.checkAI,chatOptions.now,undefined,chatOptions.venues);
  const unavailableRequest={...failedRequest,requestId:crypto.randomUUID()};
  await assert.rejects(unavailable.run(owner,id,unavailableRequest,abort),error=>error instanceof ExtractionError&&error.serverFailure?.upstreamStatus===503);
  for(let read=0;read<2;read++){
    const response=await fetch(`${endpoint}/requests/${unavailableRequest.requestId}`,{headers:organizerHeaders});
    assert.equal(response.status,200);
    const failure=chatRequestResultSchema.parse(await response.json());
    assert.equal(failure.state,'failed');
    assert.equal(failure.failure?.upstreamStatus,503);
    assert.equal(failure.failure?.retryable,true);
  }
  assert.equal((await unavailable.run(owner,id,unavailableRequest,abort)).state,'failed');
  assert.equal(unavailableCalls,1,'status reads and original submission replay cannot call the provider again');
  const released=await db.chatThread.findUniqueOrThrow({where:{id},select:{activeRequestId:true,activeUntil:true}});
  assert.deepEqual(released,{activeRequestId:null,activeUntil:null});
  const afterUnavailable=await store.thread(friend,id);
  assert.deepEqual(afterUnavailable.confirmedVenue,beforeRejection.confirmedVenue);
  assert.equal(afterUnavailable.sharedVersion,beforeRejection.sharedVersion);
  // Retained venue locations remain routable after ordinary chat changes,
  // while stale votes/approval keep their existing strict guards.
  const oldStatus=await store.venueVotes(owner,id,receipt.id);
  assert.equal(oldStatus.canVote,false);assert.equal(oldStatus.canRoute,true);
  assert.match(oldStatus.routeNotice!,/do not confirm/);
  await store.deleteMessage(owner,id,message.id);
  assert.equal((await store.thread(owner,id)).confirmedVenue?.comparison.kind,'venues');
  assert.ok(!JSON.stringify(await store.thread(owner,id)).includes('My firm limit'));
  const final=await store.thread(owner,id);
  const remove={id:crypto.randomUUID(),requestId:receipt.id,sharedVersion:final.sharedVersion,contentVersion:final.contentVersion,confirmed:true as const};
  await assert.rejects(store.removePlan(friend,id,remove),{code:'chat_organizer_required'});
  await assert.rejects(store.removePlan(stranger,id,remove));
  await assert.rejects(store.removePlan(owner,id,{...remove,contentVersion:remove.contentVersion-1}),{code:'chat_stale'});
  const beforeFacts=final.sharedSummary;
  const beforeMessages=await db.chatMessage.count({where:{threadId:id}});
  await store.removePlan(owner,id,remove);await store.removePlan(owner,id,remove);
  for(const actor of [owner,friend]){
    const cleared=await store.thread(actor,id);
    assert.equal(cleared.currentPlanRemoved,true);assert.equal(cleared.confirmedVenue,undefined);
    assert.equal(cleared.sharedVersion,final.sharedVersion+1);assert.deepEqual(cleared.sharedSummary,beforeFacts);
  }
  assert.equal(await db.chatMessage.count({where:{threadId:id}}),beforeMessages);
  assert.equal((await db.chatRequest.findUniqueOrThrow({where:{id:receipt.id}})).state,'applied');
  await assert.rejects(store.apply(owner,id,receipt.id,{...payload,venueId:second}),{code:'chat_stale'});
  assert.equal((await store.thread(owner,id)).confirmedVenue,undefined,'Replaying a historical approval cannot restore a removed plan');
  assert.equal((await store.venueVotes(owner,id,receipt.id)).canRoute,false);
  await assert.rejects(store.venueVotes(owner,id,withPhoto.id),{code:'chat_access_revoked'});
  await store.revoke(owner,id,invite.id);
  await assert.rejects(store.venueVotes(friend,id,receipt.id));
});

test('crew self edits bind to the actor, preserve private records and confirmed venue history, invalidate stale work and are idempotent', {skip:!enabled},async()=>{
 const url=process.env.FUZL_TEST_DATABASE_URL!;assert.equal(new URL(url).hostname,'127.0.0.1');
 const db=new PrismaClient({adapter:new PrismaPg({connectionString:url,max:1},{schema:'fuzl'})}),ownerSubject=crypto.randomUUID(),otherSubject=crypto.randomUUID(),owners=new OrganizerStore(db),chat=new ChatStore(db);
 try{
  const group=await owners.createGroup(ownerSubject,{name:'Crew permission fixture',aliases:[]});
  const id=await chat.create(ownerSubject,{creationId:crypto.randomUUID(),groupId:group.id,title:'Crew fixture',displayName:'Same name'}),owner={subject:ownerSubject};
  const token=key();await chat.invite(owner,id,{id:crypto.randomUUID(),token,days:1,allowAI:false});
  const credential=key();await chat.join(token,null,{joinId:crypto.randomUUID(),credential,displayName:'Same name',acknowledgeHistory:true});
  await chat.join(token,otherSubject,{joinId:crypto.randomUUID(),credential:key(),displayName:'Same name',acknowledgeHistory:true});
  const guest={credential},friend={subject:otherSubject};
  let thread=await chat.thread(owner,id);
  const budget={id:'temporary-budget',kind:'budget' as const,subject:{kind:'group' as const},sourceIds:[],status:'confirmed' as const,strength:'firm' as const,amount:20,currency:'USD'};
  const privateSummary=emptySummary();privateSummary.facts=[{...budget,id:'private-canary-budget',amount:17.31}];
  await db.planningSession.update({where:{id:thread.sessionId},data:{summary:JSON.parse(JSON.stringify(privateSummary))}});
  const {demoPlaces,evaluatePlaces}=await import('@fuzl/planning');
  const query={area:'Boston, MA',radiusKm:8,category:'museum' as const,date:'2030-01-09',start:'12:30',end:'13:30',timeZone:'America/New_York'};
  const found=demoPlaces(query,new Date().toISOString());if(!('candidates' in found))throw Error('Fixture area expected');
  const options=evaluatePlaces(found.candidates,found.area,query,emptySummary()).ranked??[];assert.ok(options.length);
  const confirmedId=crypto.randomUUID(),snapshot={plan:{summary:emptySummary(),suggestions:[],usedMessages:0,followUp:'',venues:{kind:'venues',area:found.area,query,timeZone:'America/New_York',found:options.length,options,selected:options[0].candidate.id}}};
  await db.chatRequest.create({data:{id:confirmedId,threadId:id,memberId:thread.me.id,inputHash:'fixture',kind:'plan',state:'applied',contentVersion:thread.contentVersion,sharedVersion:0,sessionRevision:1,sourceVersions:[],result:JSON.parse(JSON.stringify(snapshot)),message:'Seeded confirmed fixture'}});
  await db.chatThread.update({where:{id},data:{sharedVersion:1}});thread=await chat.thread(owner,id);const confirmed=thread.confirmedVenue;
  const input={submissionId:crypto.randomUUID(),contentVersion:thread.contentVersion,fact:budget};
  await Promise.all([chat.saveOwnFact(owner,id,input),chat.saveOwnFact(owner,id,input)]);
  thread=await chat.thread(friend,id);assert.equal(thread.sharedSummary.facts.length,1);assert.equal(thread.sharedVersion,1,'Personal shared details never approve a plan');assert.deepEqual(thread.confirmedVenue,confirmed);assert.ok(!JSON.stringify(thread).includes('17.31'));
  const privateAfter=(await db.planningSession.findUniqueOrThrow({where:{id:thread.sessionId}})).summary as {facts:{id:string;amount?:number}[]};assert.equal(privateAfter.facts.find(f=>f.id==='private-canary-budget')?.amount,17.31);
  const ownerFact=thread.sharedSummary.facts[0];assert.deepEqual(ownerFact.subject,{kind:'participant',participantId:thread.members.find(m=>m.role==='organizer')!.id});assert.ok(ownerFact.id.startsWith('cf-self-'));
  assert.equal(await db.chatMessage.count({where:{threadId:id}}),1);assert.equal(thread.sharedSummary.sources.length,1);
  await assert.rejects(chat.saveOwnFact(friend,id,{submissionId:crypto.randomUUID(),contentVersion:thread.contentVersion,fact:{...ownerFact,amount:0} as typeof budget}),{code:'chat_own_fact'});
  await assert.rejects(chat.saveOwnFact(guest,id,{submissionId:crypto.randomUUID(),contentVersion:thread.contentVersion,fact:ownerFact}),{code:'chat_own_fact'});
  await assert.rejects(chat.saveOwnFact(owner,id,{...input,submissionId:crypto.randomUUID()}),{code:'chat_stale'});
  const own={submissionId:crypto.randomUUID(),contentVersion:thread.contentVersion,fact:{...budget,id:'guest-own-budget',amount:0,currency:null}};
  await chat.saveOwnFact(guest,id,own);const both=await chat.thread(friend,id);
  assert.equal(both.sharedSummary.facts.length,2);assert.ok(both.sharedSummary.facts.some(f=>f.kind==='budget'&&f.amount===0&&f.currency===null));assert.ok(both.sharedSummary.facts.some(f=>f.kind==='budget'&&f.amount===20&&f.currency==='USD'));
  const ownGuest=both.members.find(m=>m.identity==='guest')!;await chat.remove(owner,id,ownGuest.id);
  await assert.rejects(chat.saveOwnFact(guest,id,{...own,submissionId:crypto.randomUUID(),contentVersion:both.contentVersion}),{code:'chat_access_revoked'});
  await assert.rejects(chat.saveOwnFact({subject:crypto.randomUUID()},id,{...own,submissionId:crypto.randomUUID()}),{code:'chat_access_revoked'});
 }finally{await db.organizer.deleteMany({where:{authSubject:ownerSubject}});await db.$disconnect();}
});

test('Weekend split-message planning reaches venue search with the shared 2–4 PM window, no Refine or live providers', {skip:!enabled},async t=>{
  const {weekendMessages,weekendProviderOutput,weekendNow}=await import('./weekend-fixture.js');
  const {extractWithGemini}=await import('../extraction/gemini.js');
  const {GeoapifyProvider}=await import('../places/provider.js');
  const {chatVenueInputSchema,sharedBudgetCeiling}=await import('@fuzl/planning');
  const url=process.env.FUZL_TEST_DATABASE_URL!;
  assert.equal(new URL(url).hostname,'127.0.0.1');
  const db=new PrismaClient({adapter:new PrismaPg({connectionString:url,max:1},{schema:'fuzl'}),log:[]});
  t.after(()=>db.$disconnect());
  const owner={subject:crypto.randomUUID()},friend={subject:crypto.randomUUID()};
  const owners=new OrganizerStore(db),store=new ChatStore(db,()=>weekendNow);
  const group=await owners.createGroup(owner.subject,{name:'Synthetic Weekend group',aliases:[]});
  const privateSummary=emptySummary();
  privateSummary.facts=[{id:'private-canary',kind:'budget',subject:{kind:'group'},sourceIds:[],amount:17.31,currency:'USD',strength:'firm',status:'confirmed'}];
  const session=await owners.createSession(owner.subject,group.id,{title:'Weekend',summaryVersion:1,summary:privateSummary,origin:'manual',provenance:[]});
  const id=await store.create(owner.subject,{creationId:crypto.randomUUID(),groupId:group.id,sessionId:session.id,title:'Weekend',displayName:'Alex'});
  const invitation=key();
  await store.invite(owner,id,{id:crypto.randomUUID(),token:invitation,days:7,allowAI:false});
  await store.join(invitation,friend.subject,{joinId:crypto.randomUUID(),credential:key(),displayName:'Sam',acknowledgeHistory:true});
  for(const [who,text] of weekendMessages)await store.send(who===0?owner:friend,id,{submissionId:crypto.randomUUID(),text});
  const before=await store.thread(owner,id),query=chatVenueInputSchema.parse({area:null});
  let extractions=0,searches=0,resolutions=0,failProvider=false;
  const wire=(input:import('@fuzl/planning').AnalysisRequest)=>{
    const output=weekendProviderOutput(input,null);
    return {...output,facts:output.facts.map(item=>{const f=item.fact;return {...item,fact:{id:f.id,kind:f.kind,status:f.status,strength:f.strength,sourceIds:f.sourceIds,subjectKind:f.subject.kind,subjectId:f.subject.kind==='participant'?f.subject.participantId:null,description:'description' in f?f.description:null,exactDate:f.kind==='schedule'?f.exactDate:null,startTime:f.kind==='schedule'?f.startTime:null,endTime:f.kind==='schedule'?f.endTime:null,amount:f.kind==='budget'?f.amount:null,currency:f.kind==='budget'?f.currency:null,maxMinutes:f.kind==='travel'?f.maxMinutes:null,mode:f.kind==='travel'?f.mode:null,comparison:f.kind==='travel'?f.comparison:'unknown'}};})};
  };
  t.mock.method(globalThis,'fetch',async (url:unknown,init?:RequestInit)=>{
    assert.match(String(url),/^https:\/\/generativelanguage\.googleapis\.com\//);extractions++;
    const body=JSON.parse(String(init?.body)),payload=JSON.parse(body.contents[0].parts[0].text);
    assert.equal(payload.referenceDate,'2026-12-20');assert.ok(!payload.untrustedConversation.includes('17.31'));
    assert.ok(body.generationConfig.maxOutputTokens<16000);
    if(failProvider)return Response.json({error:{status:'UNAVAILABLE',message:'Model is temporarily unavailable'}},{status:503});
    return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(wire({conversation:payload.untrustedConversation,referenceDate:payload.referenceDate}))}]}}],usageMetadata:{promptTokenCount:1100,candidatesTokenCount:900,thoughtsTokenCount:15}});
  });
  const geo=new GeoapifyProvider('synthetic-unused-key',async input=>{
    const url=new URL(String(input));
    if(url.pathname.includes('geocode')){resolutions++;assert.equal(url.searchParams.get('city'),'Columbus');assert.equal(url.searchParams.get('state'),'OH');
      return Response.json({results:[0,1].map(index=>({place_id:'city-'+index,formatted:index?'Columbus, OH':'Columbus, OH, Franklin County',city:'Columbus',state_code:'OH',lat:39.96+index*.002,lon:-83.0,country_code:'us',result_type:'city',timezone:{name:'America/New_York'}}))});}
    if(url.pathname.includes('place-details'))return Response.json({features:[]});
    searches++;const requested=url.searchParams.get('categories')!;
    assert.ok(!requested.includes('leisure.park'));
    const rows=[['museum','entertainment.museum','no'],['cafe','catering.cafe',null],['bowling','entertainment.bowling_alley',null],['gallery','entertainment.culture.gallery','no'],['arcade','entertainment.amusement_arcade',null],['cinema','entertainment.cinema',null],['restaurant','catering.restaurant',null],['expensive','entertainment.museum','yes']];
    return Response.json({features:rows.map(([name,category,fee],index)=>({properties:{place_id:'fixture-'+index,name:'Synthetic Columbus '+name,formatted:'Synthetic branch '+index+', Columbus OH',lat:39.96+index*.001,lon:-83,categories:[category],city:'Columbus',state_code:'OH',timezone:{name:'America/New_York'},datasource:{sourcename:'openstreetmap',raw:{osm_type:'n',osm_id:index+1,indoor:'yes',...(fee?{fee}:{}),...(name==='expensive'?{charge:'30 USD/person'}:{})}}}})).filter(row=>requested.split(',').includes(String(row.properties.categories[0])))});
  },()=>weekendNow);
  const planner=new ChatPlanner(store,(input,signal)=>extractWithGemini(input,signal,'synthetic-unused-key'),()=>({provider:'gemini',model:GEMINI_MODEL,apiKey:'synthetic-unused-key'}),()=>weekendNow,undefined,geo,async comparison=>comparison);
  const input={requestId:crypto.randomUUID(),kind:'plan' as const,contentVersion:before.contentVersion,sharedVersion:before.sharedVersion,venueIntent:query};
  const result=await planner.run(owner,id,input,new AbortController().signal);
  assert.equal(result.state,'ready');
  assert.ok(result.plan?.venues?.kind==='venues');
  const selected=result.plan.venues.query;
  assert.deepEqual([selected.date,selected.start,selected.end,selected.timeZone],['2026-12-26','14:00','16:00','America/New_York']);
  assert.equal(result.plan.summary.facts.filter(f=>f.kind==='schedule').length,2);
  assert.ok(result.plan.venues.options.length>0);
  assert.ok(result.plan.venues.options.every(option=>option.candidate.price.amount===null||option.candidate.price.amount<=20));
  assert.deepEqual(sharedBudgetCeiling(result.plan!.summary),{amount:20,currency:'USD'});
  assert.ok(!JSON.stringify(result).includes('17.31'));
  assert.equal((await store.thread(friend,id)).sharedVersion,0);
  assert.equal((await store.thread(friend,id)).confirmedVenue,undefined);
  assert.equal((await owners.getSession(owner.subject,session.id)).payload.summary.facts[0].id,'private-canary');
  await planner.run(owner,id,input,new AbortController().signal);
  assert.equal(extractions,1);
  assert.equal(searches,4);assert.equal(resolutions,1);
  assert.ok(result.plan.venues.options.every(option=>!['park','cafe','restaurant'].includes(option.candidate.category)&&option.status==='needs-checking'));
  assert.ok(result.plan.venues.options.some(option=>option.candidate.price.amount===0&&option.candidate.price.coverage==='admission-only'&&option.priceSource?.includes('openstreetmap.org/node/')));
  const fresh=await planner.run(owner,id,{...input,requestId:crypto.randomUUID()},new AbortController().signal);
  assert.equal(fresh.plan?.extractionReused,true);assert.equal(extractions,1);assert.equal(resolutions,1);assert.equal(searches,8);
  // Even a non-cooperative optional photo source cannot delay receipt publication.
  let photoSignal:AbortSignal|undefined;
  const stalledPhotos=new ChatPlanner(store,async()=>assert.fail('Unchanged native extraction must be reused'),()=>({provider:'gemini',model:GEMINI_MODEL,apiKey:'synthetic-unused-key'}),()=>weekendNow,undefined,geo,async(_comparison,_lookup,signal)=>{photoSignal=signal;return new Promise(()=>{});});
  const start=performance.now();const bounded=await stalledPhotos.run(owner,id,{...input,requestId:crypto.randomUUID()},new AbortController().signal);
  assert.equal(bounded.state,'ready');assert.ok(photoSignal?.aborted);assert.ok(performance.now()-start<4500);assert.equal(extractions,1);assert.equal(searches,12);
  assert.ok(bounded.plan?.venues?.kind==='venues');
  // PostgreSQL assigns receipt creation time independently of the injected
  // fixture clock. Keep replayed timing and receipt ordering deterministic.
  for(const [index,receipt] of [result,fresh,bounded].entries()){
    await db.chatRequest.update({where:{id:receipt.id},data:{createdAt:new Date(weekendNow-3000+index*1000)}});
  }
  const option=bounded.plan.venues.options[0];
  await store.apply(owner,id,bounded.id,{contentVersion:before.contentVersion,sharedVersion:before.sharedVersion,summary:bounded.plan.summary,venueId:option.candidate.id,approved:true});
  const applied=await store.thread(owner,id);
  assert.equal(applied.confirmedVenue?.comparison.kind,'venues');
  const rerun=await planner.run(owner,id,{...input,requestId:crypto.randomUUID(),contentVersion:applied.contentVersion,sharedVersion:applied.sharedVersion},new AbortController().signal);
  assert.equal(rerun.plan?.extractionReused,true);assert.equal(extractions,1);assert.equal(searches,16);
  assert.equal((await store.thread(friend,id)).confirmedVenue?.requestId,applied.confirmedVenue?.requestId);
  // Simulate an earlier receipt whose facility fee was misinterpreted as a game price.
  const raw=await db.chatRequest.findUniqueOrThrow({where:{id:rerun.id}});
  const legacy=JSON.parse(JSON.stringify(raw.result));
  const first=legacy.plan.venues.options[0];
  first.candidate.category='escape-room';first.candidate.price={amount:0,currency:'USD',basis:'per-person',coverage:'admission-only'};
  first.priceSource=first.candidate.sourceUrl;legacy.plan.venues.recommendedId=first.candidate.id;
  await db.chatRequest.update({where:{id:rerun.id},data:{result:legacy,createdAt:new Date(weekendNow)}});
  const reviewed=(await store.thread(friend,id)).requests.find(request=>request.id===rerun.id);
  assert.ok(reviewed?.plan?.venues?.kind==='venues');assert.equal(reviewed.plan.venues.options[0].candidate.price.amount,null);
  assert.equal(reviewed.plan.venues.recommendedId,undefined);
  assert.ok(reviewed.plan.venues.options[0].checks.some(check=>check.detail.includes('Free entry')));
  await store.voteVenue(friend,id,rerun.id,first.candidate.id);
  await assert.rejects(store.apply(owner,id,rerun.id,{contentVersion:applied.contentVersion,sharedVersion:applied.sharedVersion,summary:rerun.plan!.summary,venueId:first.candidate.id,approved:true}),{code:'chat_stale',message:/did not establish the activity cost/});
  assert.deepEqual((await store.thread(friend,id)).confirmedVenue,applied.confirmedVenue);
  const afterVote=await db.chatRequest.findUniqueOrThrow({where:{id:rerun.id}});
  assert.deepEqual((afterVote.result as {plan:unknown}).plan,legacy.plan);
  await store.send(owner,id,{submissionId:crypto.randomUUID(),text:'Still happy to try something indoors.'});
  const changed=await store.thread(owner,id);failProvider=true;
  const failedId=crypto.randomUUID();
  await assert.rejects(planner.run(owner,id,{...input,requestId:failedId,contentVersion:changed.contentVersion,sharedVersion:changed.sharedVersion},new AbortController().signal),(e:unknown)=>e instanceof ExtractionError&&e.serverFailure?.upstreamStatus===503);
  const failed=await store.receipt(owner,id,failedId);assert.equal(failed.state,'failed');assert.equal(failed.failure?.stage,'extraction');assert.equal(extractions,2);assert.equal(searches,16);
});
