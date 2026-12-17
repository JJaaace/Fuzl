import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatVenueComparisonSchema, emptySummary, unknownHours, unknownPrice } from '@fuzl/planning';
import type { ChatVenueSearch, PlaceCandidate } from '@fuzl/planning';
import { GeoapifyProvider } from '../places/provider.js';
import { compareVenues, discoverChatVenues, firmStartConflict, routeConflicts, venueEvidence, knownVenueClosure } from './venues.js';
import type { ChatVenueProvider } from './venues.js';
import { reviewedVenueSources } from './venue-sources.js';

const now = Date.parse('2030-01-10T00:00:00Z');
const query: ChatVenueSearch = { area: '02108', date: '2030-01-12', start: '19:00', end: null, timeZone: 'America/New_York', radiusKm: 8, category: 'any' };
const area = { label:'Boston, MA', lat:42.36, lon:-71.06, timeZone:'America/New_York' };
const place: PlaceCandidate = { id:'branch-1', name:'Synthetic Bowling', address:'24 Test St, Boston, MA', source:'geoapify',
  sourceUrl:'https://example.invalid/branch-1', lat:42.36, lon:-71.06, retrievedAt:new Date(now).toISOString(),
  category:'bowling', price:unknownPrice, hours:unknownHours };
const photo = {image:'https://upload.wikimedia.org/wikipedia/commons/0/03/Synthetic.jpg',
  source:'https://commons.wikimedia.org/wiki/File:Synthetic.jpg',credit:'Fixture photographer',license:'CC BY 4.0'};

test('only explicitly checked, licensed photos match the complete venue identity', () => {
  const registry = [{ id:place.id,name:place.name,address:place.address,lat:place.lat,lon:place.lon,photo,
    price:{amount:0,currency:'USD',checkedOn:'2030-01-09',url:'https://example.invalid/public-price'} }];
  assert.equal(venueEvidence(place,now,JSON.stringify(registry))?.photo?.credit,photo.credit);
  for (const change of [{id:'branch-2'},{name:'Different listing'},{address:'26 Test St, Boston, MA'}, {lat:42.362}]) {
    assert.equal(venueEvidence({...place,...change},now,JSON.stringify(registry)),null);
  }
  assert.equal(venueEvidence(place,now,JSON.stringify([...registry,...registry])),null);
  const bad = [{...registry[0],photo:{...photo,image:'https://upload.wikimedia.org.evil.invalid/wikipedia/commons/0/03/Synthetic.jpg'}}];
  assert.equal(venueEvidence(place,now,JSON.stringify(bad)),null);
  assert.equal(venueEvidence(place,now,JSON.stringify([{...registry[0],photo:{...photo,source:'https://commons.wikimedia.org/wiki/File:Another.jpg'}}])),null);
  assert.equal(venueEvidence(place,now+86400000*7,JSON.stringify(registry))?.price,undefined);
});

test('vetted Boston sources provide branch-specific admission and photos, and exclude a regular weekend closure',()=>{
  const at=Date.parse('2026-12-17T16:00:00Z');
  const candidates:PlaceCandidate[]=reviewedVenueSources.map(source=>({...place,id:source.id,name:source.name,address:source.address,lat:source.lat,lon:source.lon,
    sourceUrl:'https://example.invalid/'+source.id,category:'museum'}));
  const date={...query,date:'2026-12-19',start:'12:30'};
  assert.equal(knownVenueClosure(candidates[2],date,at),true);
  const compared=compareVenues(area,candidates,date,{version:'fixture',privateSpending:[]},emptySummary(),at,undefined,'default');
  assert.equal(compared.options.length,2);
  assert.ok(compared.options.every(option=>option.photo?.credit&&option.candidate.price.amount===18&&option.candidate.price.coverage==='admission-only'&&option.status==='needs-checking'));
  assert.ok(compared.options.every(option=>option.visitor&&option.visitor.address!==option.candidate.address));
  const cheap=compareVenues(area,candidates,date,{version:'fixture',privateSpending:[{state:'known',amount:17,currency:'USD'}]},emptySummary(),at,undefined,'default');
  assert.equal(cheap.options.length,0);
});

test('comparison is bounded, deduplicates branches, and keeps private budgets and unknown prices out of fit claims', () => {
  const winner = {...place,id:'another',name:'Synthetic Free Museum',sourceUrl:'https://example.invalid/another',category:'museum' as const,
    price:{ amount:0,currency:'USD',basis:'per-person' as const, coverage:'total' as const }};
  const expensive = {...place,id:'over-budget',name:'Synthetic Expensive',sourceUrl:'https://example.invalid/over-budget',
    price:{...winner.price,amount:25}};
  const prices = [winner, expensive].map(({id, name, address, lat, lon, price}) => ({
    id, name, address, lat, lon, price: {amount: price.amount, currency:'USD', checkedOn:'2030-01-09', url:`https://example.invalid/prices/${id}`},
  }));
  const result = compareVenues(area,[place,{...place,id:'duplicate'},winner,expensive],query,
    {version:'fixture',privateSpending:[{state:'known',amount:19.91,currency:'USD'}]},emptySummary(),now,JSON.stringify(prices));
  assert.equal(chatVenueComparisonSchema.safeParse(result).success,true);
  assert.equal(result.options.length,2);
  assert.ok(result.options.some(option=>option.candidate.price.amount===null));
  assert.ok(result.options.some(option=>option.candidate.price.amount===0 && option.priceSource?.endsWith('/another')));
  assert.ok(result.options.every(option=>option.status==='needs-checking'));
  assert.ok(result.options.every(option=>option.checks.every(check=>check.kind!=='private-budget')));
  assert.ok(!JSON.stringify(result).includes('19.91'));
  assert.ok(!JSON.stringify(result).includes('over-budget'));
});

test('past days never reach discovery, and firm windows and route boundaries survive optional end times', async () => {
  const never = { search: async () => { assert.fail('No provider call expected'); }, driveTimes: async()=>[] } satisfies ChatVenueProvider;
  await assert.rejects(discoverChatVenues(never,{...query,date:'2026-11-14'},now,new AbortController().signal), {code:'venue_time'});
  const summary = emptySummary();
  summary.facts.push({id:'window',kind:'schedule',subject:{kind:'group'},sourceIds:[],status:'confirmed',strength:'firm',
    description:null,exactDate:query.date,startTime:'19:30',endTime:'21:00'});
  assert.equal(firmStartConflict(query,summary),true);
  summary.facts.push({id:'drive',kind:'travel',subject:{kind:'group'},sourceIds:[],status:'confirmed',strength:'firm',mode:'Driving',maxMinutes:20,comparison:'under'});
  const me={memberId:'member',shared:false,minutes:{'branch-1':20}};
  const active=[{id:'member',planningParticipantId:null}];
  assert.equal(routeConflicts(place.id,summary,[me],active),true);
  assert.equal(routeConflicts(place.id,summary,[{...me,mode:'walk'}],active),false);
  assert.equal(routeConflicts(place.id,summary,[{...me,minutes:{}}],active),false);
  assert.equal(routeConflicts(place.id,summary,[me],[]),false);
});

test('route matrix uses the exact leading-zero ZIP, indexed targets and round-up minutes, preserving nulls', async () => {
  let calls=0;
  const request: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin,'https://api.geoapify.com');
    calls++;
    if (calls===1) {
      assert.equal(url.searchParams.get('postcode'),'02108');
      return Response.json({results:[{
        country_code:'us',result_type:'postcode',postcode:'02108',formatted:'Boston, MA',lat:42.36,lon:-71.06,
      }]});
    }
    assert.equal(init?.method,'POST');
    assert.deepEqual(JSON.parse(String(init?.body)),{
      mode:'drive',sources:[{location:[-71.06,42.36]}],targets:[{location:[-71.09,42.39]},{location:[-71.01,42.37]}],
    });
    return Response.json({sources_to_targets:[[{source_index:0,target_index:1,time:null},{source_index:0,target_index:0,time:721}]]});
  };
  const provider = new GeoapifyProvider('synthetic-fixture-key',request);
  assert.deepEqual(await provider.driveTimes('02108',[{lat:42.39,lon:-71.09},{lat:42.37,lon:-71.01}],new AbortController().signal),[13,null]);
  assert.equal(calls,2);
});
