import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatVenueIntentSchema, emptySummary, suggestVenueTime } from '@fuzl/planning';
import type { PlanningFact } from '@fuzl/planning';

const boston = chatVenueIntentSchema.parse({area:'Boston, MA'});
const east = 'America/New_York';
const now = Date.parse('2026-12-17T16:00:00Z');
type Schedule = Extract<PlanningFact,{kind:'schedule'}>;
const schedule = (overrides:Partial<Schedule> = {}):Schedule => ({
  id:'time',kind:'schedule',subject:{kind:'group'},sourceIds:[],status:'proposed',strength:'flexible',
  exactDate:'2026-12-17',startTime:'13:00',endTime:null,description:'At 1 PM',...overrides,
});

test('preserves the exact 1 PM start and proposes within a source-backed window',()=>{
  const summary=emptySummary();
  summary.facts=[schedule()];
  const picked=suggestVenueTime(boston,summary,east,now);
  assert.ok('query' in picked);
  assert.equal(picked.query.start,'13:00');
  assert.equal(picked.timing,'conversation');
  summary.facts=[schedule({startTime:'11:30',endTime:'14:00',description:'Anytime until 2 PM'})];
  const buffered=suggestVenueTime(boston,summary,east,now);
  assert.ok('query' in buffered);
  assert.equal(buffered.query.start,'12:00');
  assert.equal(buffered.query.end,'14:00');
  assert.ok('message' in suggestVenueTime(boston,summary,east,now+3*3600000));
});

test('defaults to a future local start, waits for consent before rolling the date, and handles UTC midnight',()=>{
  const summary=emptySummary(), at=Date.parse('2026-12-18T02:10:00Z');
  const late=suggestVenueTime(boston,summary,east,at);
  assert.ok('message' in late);
  assert.deepEqual(late.alternative,{date:'2026-12-18',start:'17:00'});
  const pacific=suggestVenueTime(boston,summary,'America/Los_Angeles',at);
  assert.ok('query' in pacific);
  assert.equal(pacific.query.date,'2026-12-17');
  assert.equal(pacific.query.start,'19:30');
  assert.equal(pacific.timing,'default');
  const tokyo=suggestVenueTime(boston,summary,'Asia/Tokyo',at);
  assert.ok('query' in tokyo);
  assert.equal(tokyo.query.date,'2026-12-18');
});

test('past, conflicting, DST-ambiguous and date-less weekday claims fail closed',()=>{
  const summary=emptySummary();
  summary.facts=[schedule({startTime:'10:00'})];
  assert.ok('message' in suggestVenueTime(boston,summary,east,now));
  summary.facts=[schedule({exactDate:null,startTime:null,description:'Maybe Friday evening'})];
  assert.ok('message' in suggestVenueTime(boston,summary,east,now));
  summary.facts=[schedule(),schedule({id:'different',startTime:'14:00'})];
  assert.ok('message' in suggestVenueTime(boston,summary,east,now));
  assert.ok('message' in suggestVenueTime({...boston,date:'2027-11-07',start:'01:30'},emptySummary(),east,now));
});

function bostonReceiptTiming() {
  const summary=emptySummary();
  summary.participants=[{id:'avery',name:'Avery'},{id:'morgan',name:'Morgan'}];
  summary.speakers=[{id:'csp-avery',label:'Avery',participantId:'avery'},{id:'csp-morgan',label:'Morgan',participantId:'morgan'}];
  summary.sources=[
    {id:'cs-cutoff',speakerId:'csp-avery',text:'Avery: I can only stay until 2 PM on December 19, 2026.'},
    {id:'cs-proposal',speakerId:'csp-morgan',text:'Morgan: Let’s visit on December 19, 2026, from 12:30 to 1:30 PM Eastern.'},
  ];
  const extraction={reviewed:false,reportedStatus:'proposed' as const,uncertainty:'Fixture',scope:'current' as const,supersedes:[]};
  const cutoff=schedule({id:'cf-cutoff',subject:{kind:'speaker',speakerId:'csp-avery'},sourceIds:['cs-cutoff'],
    strength:'firm',exactDate:'2026-12-19',startTime:null,endTime:'14:00',description:null,extraction});
  const proposed=schedule({id:'cf-proposal',subject:{kind:'unknown'},sourceIds:['cs-proposal'],strength:'unknown',
    exactDate:'2026-12-19',startTime:'12:30',endTime:'13:30',description:'Proposed outing window',extraction});
  summary.facts=[cutoff,schedule({...cutoff,id:'cf-old-cutoff',subject:{kind:'unknown'},strength:'unknown',extraction:{...extraction,scope:'historical'}}),proposed];
  return {summary,cutoff,proposed};
}

const bostonAttempt = Date.parse('2026-12-17T20:44:19.816Z');

test('the Boston receipt uses its exact proposed window while retaining the other member’s end-only limit',()=>{
  const {summary}=bostonReceiptTiming();
  const original=structuredClone(summary);
  const result=suggestVenueTime({...boston,timeZone:east},summary,east,bostonAttempt);
  assert.ok('query' in result, JSON.stringify(result));
  assert.deepEqual([result.query.date,result.query.start,result.query.end,result.query.timeZone,result.timing],
    ['2026-12-19','12:30','13:30',east,'conversation']);
  assert.deepEqual(summary,original);
});

test('a proposed window still respects an earlier end or later start from another member',()=>{
  const {summary,cutoff}=bostonReceiptTiming();
  for(const limit of [{...cutoff,endTime:'13:00'}, {...cutoff,startTime:'13:00'}]){
    summary.facts[0]=limit;
    const result=suggestVenueTime(boston,summary,east,bostonAttempt);
    assert.ok('message' in result);
    assert.match(result.message,/outside the recorded availability/);
  }
  summary.facts[0]={...cutoff,startTime:'12:00',endTime:null,description:'I can start at noon'};
  const fixedStart=suggestVenueTime(boston,summary,east,bostonAttempt);
  assert.ok('message' in fixedStart);
  assert.match(fixedStart.message,/differs from another recorded start/);
});

test('a missing source cannot supply a proposed time and the end-only limit gives a specific explanation',()=>{
  const {summary,proposed}=bostonReceiptTiming();
  proposed.sourceIds=['missing-source'];
  const result=suggestVenueTime(boston,summary,east,bostonAttempt);
  assert.ok('message' in result);
  assert.match(result.message,/No suggested start fits before the recorded end time/);
});
