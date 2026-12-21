import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatVenueIntentSchema, emptySummary, suggestVenueTime, summaryReferencesValid, sharedBudgetCeiling, budgetMeaning } from '@fuzl/planning';
import { citedClockWindow } from '../extraction/schedule-window.js';
import { nativeContext, bindNativeSummary } from './planning.js';
import {revalidateStoredExtraction} from './reuse-extraction.js';
import { reconcileNativeSchedules } from './schedule-corrections.js';
import type { ChatSnapshot } from './store.js';
import { weekendExtraction, weekendMessages, weekendNow } from './weekend-fixture.js';

const members = ['d1111111-1111-4111-8111-111111111111','d2222222-2222-4222-8222-222222222222'];
const intent = chatVenueIntentSchema.parse({area:'Columbus, Ohio'});
const zone = 'America/New_York';
function fixture(startTime: string | null) {
  const snapshot = {
    job:{id:crypto.randomUUID()},thread:{members:members.map(id=>({id,displayName:'Same name',planningParticipantId:null}))},
    messages:weekendMessages.map(([person,body],i)=>({id:crypto.randomUUID(),memberId:members[person],body,sequence:i+1,kind:'person',changeVersion:i+3,deletedAt:null})),
  } as unknown as ChatSnapshot;
  const context=nativeContext(snapshot);
  const extracted=weekendExtraction({conversation:context.conversation,referenceDate:'2026-12-20',expectedProvider:'gemini'},startTime);
  return {...bindNativeSummary(extracted.summary,snapshot,context),snapshot};
}

test('a shared PM suffix validates both boundaries without accepting an ambiguous or unrelated range',()=>{
  assert.deepEqual(citedClockWindow(['2 to 4 pm eastern']),{start:'14:00',end:'16:00'});
  assert.deepEqual(citedClockWindow(['12:30 to 1:30 PM']),{start:'12:30',end:'13:30'});
  assert.deepEqual(citedClockWindow(['10 AM to 2 PM']),{start:'10:00',end:'14:00'});
  for(const quotes of [
    ['2 to','4 PM'],['11 to 1 PM'],['2 to 4'],['2 to 4 PM or 5 to 6 PM'],['2 to 4 PM','Actually after 3 PM'],['Dec 26','Dec 27, 2 to 4 PM'],
  ]) assert.equal(citedClockWindow(quotes),null);
  const {summary}=fixture('14:00');
  assert.deepEqual(summary.facts.filter(f=>f.kind==='schedule').map(f=>[f.exactDate,f.startTime,f.endTime,f.status]),[
    [null,'14:00','16:00','proposed'],[null,'14:00','16:00','proposed'],
  ]);
  const unsupported=fixture('15:00');
  assert.ok(unsupported.summary.facts.filter(f=>f.kind==='schedule').every(f=>f.startTime===null));
});

test('Weekend stored partial receipt is repaired in the working proposal with both senders, budget and source evidence intact',()=>{
  const {summary,sourceMap,snapshot}=fixture(null);
  const before=structuredClone(summary);
  const original=suggestVenueTime(intent,summary,zone,weekendNow);
  assert.ok('message' in original);
  assert.match(original.message,/no supported start was found/);
  const repaired=reconcileNativeSchedules(summary,sourceMap,snapshot.messages,'2026-12-20');
  const selected=suggestVenueTime(intent,repaired,zone,weekendNow);
  assert.ok('query' in selected,JSON.stringify(selected));
  assert.deepEqual([selected.query.date,selected.query.start,selected.query.end,selected.query.timeZone,selected.timing],['2026-12-26','14:00','16:00',zone,'conversation']);
  assert.match(selected.timingNote!,/Year 2026 proposed/);
  assert.deepEqual(repaired.facts.filter(f=>f.kind!=='schedule'),before.facts.filter(f=>f.kind!=='schedule'));
  assert.deepEqual(sharedBudgetCeiling(repaired),{amount:20,currency:'USD'});
  assert.deepEqual(repaired.sources,before.sources);
  assert.deepEqual(summary,before);
  assert.ok(repaired.facts.filter(f=>f.kind==='schedule').every(f=>f.exactDate===null&&!f.extraction?.reviewed));
  assert.ok(summaryReferencesValid(repaired));
});

test('recovery requires a current source-linked single-sender window and does not bypass other participants',()=>{
  const {summary,sourceMap,snapshot}=fixture(null);
  const schedule=summary.facts.find(f=>f.kind==='schedule')!;
  const samePerson=schedule.sourceIds[1];
  const otherSource=summary.facts.filter(f=>f.kind==='schedule')[1].sourceIds[0];
  for(const change of [
    (s:typeof summary)=>{s.facts[0].sourceIds=[schedule.sourceIds[0],otherSource];},
    (s:typeof summary)=>{s.sources.find(q=>q.id===samePerson)!.text+=' fabricated';},
    (s:typeof summary)=>{s.facts[0].extraction!.scope='historical';},
    (s:typeof summary)=>{s.facts[0].extraction!.reviewed=true;},
    (s:typeof summary)=>{s.facts[0].status='conflicting';},
  ]){
    const copy=structuredClone(summary);change(copy);
    const result=reconcileNativeSchedules(copy,sourceMap,snapshot.messages,'2026-12-20');
    assert.equal(result.facts[0].kind==='schedule'&&result.facts[0].startTime,null);
  }
  const repaired=reconcileNativeSchedules(summary,sourceMap,snapshot.messages,'2026-12-20');
  const other=repaired.facts.filter(f=>f.kind==='schedule')[1];
  assert.equal(other.kind,'schedule');
  if(other.kind==='schedule')other.endTime='13:30';
  assert.ok('message' in suggestVenueTime(intent,repaired,zone,weekendNow));
  const differentDate=structuredClone(repaired);
  const fact=differentDate.facts.filter(f=>f.kind==='schedule')[1];
  if(fact.kind==='schedule') {fact.exactDate='2026-12-27';fact.startTime='14:00';fact.endTime='16:00';}
  assert.ok('message' in suggestVenueTime(intent,differentDate,zone,weekendNow));
  const blank=emptySummary();
  assert.ok('message' in suggestVenueTime({...intent,date:'2026-12-26',start:'14:00',end:'16:00'},blank,zone,Date.parse('2026-12-26T20:00:00Z')));
});

test('the recorded casual spending cap remains firm without treating a plain spending statement as a maximum',()=>{
  const {summary}=fixture(null);
  const fact=summary.facts.filter(f=>f.kind==='budget')[1];
  assert.equal(fact.kind,'budget');
  if(fact.kind!=='budget')return;
  assert.equal(budgetMeaning(fact,summary).comparison,'maximum');
  const quote=summary.sources.find(q=>q.id===fact.sourceIds[0])!;
  quote.text='I can spend $20.';
  assert.equal(budgetMeaning(fact,summary).comparison,'unknown');
  quote.text='I can only spend at least $20.';
  assert.equal(budgetMeaning(fact,summary).comparison,'unknown');
});

test('a stored initial native result can be revalidated against its exact messages; altered quotes and reviewed claims are ineligible',()=>{
  const {summary,sourceMap,snapshot}=fixture(null);
  snapshot.thread.sharedVersion=0;
  const request={conversation:nativeContext(snapshot).conversation,referenceDate:'2026-12-21',expectedProvider:'gemini' as const};
  assert.ok(revalidateStoredExtraction(summary,sourceMap,snapshot,request));
  const altered=structuredClone(summary);altered.sources[0].text+=' invented';
  assert.equal(revalidateStoredExtraction(altered,sourceMap,snapshot,request),null);
  const reviewed=structuredClone(summary);reviewed.facts[0].extraction!.reviewed=true;
  assert.equal(revalidateStoredExtraction(reviewed,sourceMap,snapshot,request),null);
});
