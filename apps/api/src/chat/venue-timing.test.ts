import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatVenueIntentSchema, emptySummary, suggestVenueTime } from '@fuzl/planning';
import type { PlanningFact } from '@fuzl/planning';

const boston = chatVenueIntentSchema.parse({area:'Boston, MA'});
const east = 'America/New_York';
const now = Date.parse('2026-12-17T16:00:00Z');
const schedule = (overrides:Partial<Extract<PlanningFact,{kind:'schedule'}>> = {}):PlanningFact => ({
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
