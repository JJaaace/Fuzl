import assert from 'node:assert/strict';
import {test} from 'node:test';
import { outingAreaFromMessages, previousAreaChoice } from './outing-area.js';
import { parseUsArea, venueActivityIntent, venueActivityMatch, emptySummary, chatVenueInputSchema, chatRequestInput } from '@fuzl/planning';
import { digest } from './store.js';
import { GeoapifyProvider } from '../places/provider.js';

const messages=(...bodies:string[])=>bodies.map(body=>({body}));
test('explicit city/state chat and unpunctuated area resolve without treating origins or conflicting destinations as outings',()=>{
  assert.deepEqual(parseUsArea('Columbus OH'),{city:'Columbus',state:'OH',zip:null});
  assert.deepEqual(parseUsArea('Portland Oregon'),{city:'Portland',state:'OR',zip:null});
  assert.equal(parseUsArea('02108')?.zip,'02108');
  assert.equal(outingAreaFromMessages(messages('Let’s do something in Columbus OH Saturday Dec 26?','2 to 4 pm works for me')),'Columbus, OH');
  assert.equal(outingAreaFromMessages(messages('Can we do something in Columbus Saturday Dec 26?')),'Columbus');
  assert.equal(outingAreaFromMessages(messages('Let’s meet in Portland, Oregon on Friday.')),'Portland, OR');
  assert.equal(outingAreaFromMessages(messages('I live in Columbus OH','I can spend $20')) ,null);
  assert.equal(outingAreaFromMessages(messages('Let’s meet in Columbus, OH','Let’s go in Boston, MA')),null);
  assert.equal(chatVenueInputSchema.parse({area:null}).area,null);
});
test('two nearby provider records for one city are a single area; different cities, unknown zones and far-apart records stay ambiguous',async()=>{
  const signals:URL[]=[];
  const rows=[{place_id:'osm',formatted:'Columbus, OH, Franklin County',lat:39.962,lon:-83.001,city:'Columbus',state_code:'OH',result_type:'city',country_code:'us',timezone:{name:'America/New_York'}},{place_id:'other',formatted:'Columbus, OH',lat:39.965,lon:-83.004,city:'Columbus',state_code:'OH',result_type:'city',country_code:'us',timezone:{name:'America/New_York'}}];
  const p=new GeoapifyProvider('synthetic',async input=>{signals.push(new URL(String(input)));return Response.json({results:rows});});
  const resolved=await p.resolve({area:'Columbus OH'},new AbortController().signal);
  assert.ok('area' in resolved);assert.equal(resolved.area.state,'OH');assert.equal(signals[0].searchParams.get('city'),'Columbus');assert.equal(signals[0].searchParams.get('state'),'OH');
  rows[1]={...rows[1],lat:40.5};assert.ok('choices' in await p.resolve({area:'Columbus, OH'},new AbortController().signal));
  rows[1]={...rows[1],state_code:'GA',timezone:{name:'America/New_York'}};assert.ok('choices' in await p.resolve({area:'Columbus'},new AbortController().signal));
});
test('firm indoor preference removes park listings without claiming verified indoor access',()=>{
  const summary=emptySummary();summary.facts=[{id:'indoor',kind:'preference',description:'Something indoors is a must',subject:{kind:'group'},status:'confirmed',strength:'firm',sourceIds:[]}];
  const intent=venueActivityIntent(summary);assert.ok(['museum','gallery','bowling','arcade','cinema'].every(category=>intent.categories.includes(category as typeof intent.categories[number])));assert.ok(!intent.categories.includes('park'));
  assert.equal(venueActivityMatch({category:'park'} as never,intent),'excluded');assert.equal(venueActivityMatch({category:'museum',name:'Fixture museum'} as never,intent),'match');
});

test('legacy duplicate-area clarification recovers the state only when the stored request digest proves it',()=>{
  const input=chatRequestInput.parse({requestId:crypto.randomUUID(),kind:'plan',contentVersion:11,sharedVersion:0,venueIntent:{area:'Columbus OH'}});
  const receipt={id:input.requestId,contentVersion:11,sharedVersion:0,inputHash:digest(JSON.stringify(input)),result:{plan:{venues:{kind:'choose-area',choices:[{id:'one',label:'Columbus, OH, Franklin County, USA'},{id:'two',label:'Columbus, OH, USA'}]}}}};
  assert.equal(previousAreaChoice('columbus',receipt,digest),'Columbus OH');
  assert.equal(previousAreaChoice('Columbus',{...receipt,inputHash:'unverified'},digest),null);
  assert.equal(previousAreaChoice('Boston',receipt,digest),null);
});
