import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatVenueComparisonSchema, emptySummary, unknownHours, unknownPrice, venueActivityIntent, venueRelevanceFixture } from '@fuzl/planning';
import type { ChatVenueSearch, PlaceCandidate } from '@fuzl/planning';
import { GeoapifyProvider } from '../places/provider.js';
import { compareVenues, discoverChatVenues, firmStartConflict, routeConflicts, venueEvidence, knownVenueClosure, preferredVenueCategories } from './venues.js';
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

const relevancePlaces:PlaceCandidate[]=[
  {...place,sourceUrl:'https://example.invalid/history',id:'history',name:'Synthetic city history museum',category:'museum'},
  {...place,sourceUrl:'https://example.invalid/art',id:'art',name:'Synthetic art museum',category:'museum'},
  {...place,sourceUrl:'https://example.invalid/natural',id:'natural',name:'Synthetic natural history museum',category:'museum'},
  {...place,sourceUrl:'https://example.invalid/cafe',id:'cafe',name:'Synthetic coffee house',category:'cafe'},
  {...place,sourceUrl:'https://example.invalid/park',id:'park',name:'Synthetic city park',category:'park'},
];
const compare=(summary=venueRelevanceFixture('open'),candidates=relevancePlaces)=>compareVenues(area,candidates,query,{version:'fixture',privateSpending:[]},summary,now,undefined,'conversation');

test('open-ended preferences need no category or venue, select varied activities and never verify atmosphere, price or travel',()=>{
  const summary=venueRelevanceFixture('open');
  assert.ok(['museum','park','cafe','gallery','arcade'].every(category=>preferredVenueCategories(summary).includes(category as ReturnType<typeof preferredVenueCategories>[number])));
  const result=compare(summary);
  assert.equal(result.options.length,3);
  assert.equal(new Set(result.options.map(option=>option.candidate.category)).size,3);
  assert.ok(result.options.every(option=>option.status==='needs-checking'&&option.candidate.price.amount===null));
  assert.ok(result.options.every(option=>option.checks.some(check=>check.kind==='travel'&&check.status==='needs-checking')));
  assert.match(result.searchNote!,/do not verify quietness/);
  assert.ok(result.options.every(option=>!/hidden gem|verified quiet|within.*budget/i.test(option.reason)));
  assert.equal(chatVenueComparisonSchema.safeParse(result).success,true);
  const cafe=relevancePlaces.find(candidate=>candidate.id==='cafe')!;
  assert.equal(compare(summary,[cafe,{...cafe,id:'another-cafe',name:'Another synthetic café',sourceUrl:'https://example.invalid/another-cafe'}]).options.length,1,
    'Open discovery does not fill three cards with the same activity when coverage is sparse');
});

test('history museums are actual activity matches; unrelated and unknown-theme listings cannot pad a specific request',()=>{
  const summary=venueRelevanceFixture('specific');
  assert.deepEqual(preferredVenueCategories(summary),['museum']);
  const result=compare(summary);
  assert.deepEqual(result.options.map(option=>option.candidate.id),['history']);
  assert.equal(result.options[0].activityLabel,'History museum');
  assert.match(result.options[0].reason,/requested history museum/);
  assert.equal(result.options[0].status,'needs-checking');
  const empty=compare(summary,relevancePlaces.filter(candidate=>candidate.id!=='history'));
  assert.deepEqual(empty.options,[]);
  assert.match(empty.message!,/No listed history museum.*wider radius/);
});

test('flexible activities label alternatives separately; a firm activity survives other people being open to ideas',()=>{
  const flexible=venueRelevanceFixture('flexible');
  assert.ok(preferredVenueCategories(flexible).length>1);
  const result=compare(flexible);
  assert.equal(result.options[0].candidate.id,'history');
  assert.equal(result.options[0].alternativeTo,undefined);
  assert.ok(result.options.slice(1).every(option=>option.alternativeTo==='history museum'));
  const broad=structuredClone(flexible);
  broad.facts.push({id:'broad-museum',kind:'activity',subject:{kind:'group'},sourceIds:[],status:'proposed',strength:'flexible',description:'Museum'});
  const broadOptions=compare(broad).options;
  assert.ok(broadOptions.some(option=>option.candidate.id==='art'));
  assert.ok(broadOptions.filter(option=>option.candidate.id==='art').every(option=>!/requested history museum/.test(option.reason)),
    'A broader museum preference cannot falsely label every museum as history');
  flexible.facts[0].strength='firm';
  assert.deepEqual(compare(flexible).options.map(option=>option.candidate.id),['history']);
  const negative=venueRelevanceFixture('open');
  negative.facts.push({id:'exclude',kind:'activity',subject:{kind:'group'},sourceIds:[],status:'proposed',strength:'firm',description:'No museums'});
  assert.ok(!preferredVenueCategories(negative).includes('museum'));
  assert.ok(compare(negative).options.every(option=>option.candidate.category!=='museum'));
  const unsupported=venueRelevanceFixture('specific');
  assert.equal(unsupported.facts[0].kind,'activity');
  if(unsupported.facts[0].kind==='activity')unsupported.facts[0].description='Must be a library';
  assert.deepEqual(preferredVenueCategories(unsupported),[]);
  assert.equal(compare(unsupported).options.length,0);
  assert.match(compare(unsupported).message!,/firm activity requirements.*supported category/);
});

test('historical/conflicting claims cannot narrow discovery, and private activity constraints never enter public query selection',()=>{
  const summary=venueRelevanceFixture('specific');
  summary.facts[0].status='conflicting';
  assert.equal(venueActivityIntent(summary).label,null);
  summary.facts[0].status='proposed';
  summary.facts[0].extraction={scope:'historical',reviewed:false,reportedStatus:'proposed',uncertainty:'Old activity',supersedes:[]};
  assert.equal(venueActivityIntent(summary).label,null);
  const publicSummary=venueRelevanceFixture('open');
  const privateSummary=venueRelevanceFixture('specific');
  const result=compareVenues(area,relevancePlaces,query,{version:'fixture',privateSpending:[],checkingSummary:privateSummary},publicSummary,now,undefined,'conversation',publicSummary);
  assert.deepEqual(result.options.map(option=>option.candidate.id),['history']);
  assert.doesNotMatch(JSON.stringify(result),/requested history museum/);
});

test('a known price over a firm limit stays excluded despite activity relevance and unknown cost does not become zero',()=>{
  const summary=venueRelevanceFixture('specific');
  const expensive={...relevancePlaces[0],price:{amount:26,currency:'USD',basis:'per-person' as const,coverage:'total' as const}};
  assert.equal(compare(summary,[expensive]).options.length,0);
  assert.match(compare(summary,[expensive]).message!,/firm checks/);
  assert.equal(compare(summary,[relevancePlaces[0]]).options[0].candidate.price.amount,null);
});

test('bounded independent discovery partitions protect activity coverage without private payloads',async()=>{
  for(const scenario of ['open','specific'] as const){
    const calls:URL[]=[];
    const provider=new GeoapifyProvider('synthetic-fixture-key',async input=>{
      const url=new URL(String(input));calls.push(url);
      assert.deepEqual([...url.searchParams.keys()].sort(),['apiKey','bias','categories','filter','limit']);
      return Response.json({features:[]});
    });
    await provider.searchResolved(area,query,new AbortController().signal,preferredVenueCategories(venueRelevanceFixture(scenario)));
    assert.equal(calls.length,scenario==='specific'?1:4);
    assert.equal(calls.reduce((sum,url)=>sum+Number(url.searchParams.get('limit')),0),20);
    if(scenario==='specific')assert.equal(calls[0].searchParams.get('categories'),'entertainment.museum');
    else assert.ok(calls.some(url=>url.searchParams.get('categories')?.includes('entertainment.amusement_arcade')&&!url.searchParams.get('categories')?.includes('catering')));
  }
});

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
  const museums=emptySummary();
  museums.facts.push({id:'museum-request',kind:'activity',subject:{kind:'group'},sourceIds:[],status:'proposed',strength:'firm',description:'Museum'});
  assert.equal(knownVenueClosure(candidates[2],date,at),true);
  const compared=compareVenues(area,candidates,date,{version:'fixture',privateSpending:[]},museums,at,undefined,'default');
  assert.equal(compared.options.length,2);
  assert.ok(compared.options.every(option=>option.photo?.credit&&option.candidate.price.amount===18&&option.candidate.price.coverage==='admission-only'&&option.status==='needs-checking'));
  assert.ok(compared.options.every(option=>option.visitor&&option.visitor.address!==option.candidate.address));
  const cheap=compareVenues(area,candidates,date,{version:'fixture',privateSpending:[{state:'known',amount:17,currency:'USD'}]},museums,at,undefined,'default');
  assert.equal(cheap.options.length,0);
  if(museums.facts[0].kind==='activity')museums.facts[0].description='History museum';
  const history=compareVenues(area,candidates,date,{version:'fixture',privateSpending:[]},museums,Date.parse('2026-12-18T16:00:00Z'),undefined,'conversation');
  assert.equal(history.options.length,2);
  assert.ok(history.options.every(option=>option.activitySource&&option.activityLabel==='History museum'));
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
