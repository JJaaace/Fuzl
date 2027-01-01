import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chatVenueIntentSchema,chatVenueComparisonSchema,parseUsArea,sharedBudgetCeiling,suggestVenueTime,venueActivityIntent,summaryReferencesValid} from '@fuzl/planning';
import type {AnalysisRequest,PlanningFact,PlaceCandidate} from '@fuzl/planning';
import {validateExtraction} from '../extraction/validate.js';
import {GeoapifyProvider} from '../places/provider.js';
import {bindNativeSummary,nativeContext} from './planning.js';
import {reconcileNativeSchedules} from './schedule-corrections.js';
import {outingAreaFromMessages} from './outing-area.js';
import {compareVenues,knownVenueClosure,routeConflicts,providerAdmissionSource,reviewListingPrices} from './venues.js';
import {pool,qualityCases,tags} from './recommendation-quality-fixtures.js';
import type {QualityCase} from './recommendation-quality-fixtures.js';
import type {ChatSnapshot} from './store.js';

type FactDetails={ [K in PlanningFact['kind']]:Omit<Extract<PlanningFact,{kind:K}>,'id'|'subject'|'sourceIds'|'status'|'strength'> }[PlanningFact['kind']];
const now=Date.parse('2026-12-21T16:00:00Z');
const memberIds=['d1111111-1111-4111-8111-111111111111','d2222222-2222-4222-8222-222222222222'];
function fixture(scenario:QualityCase){
  const rows:{body:string;memberId:string}[]=[];
  const claims:{fact:PlanningFact;scope:'current'|'historical';uncertainty:string;supersedes:string[]}[]=[];
  const send=(person:number,body:string)=>{rows.push({body,memberId:memberIds[person]});return `q${rows.length}`;};
  const fact=(person:number,body:string,fields:FactDetails,firm=true,scope:'current'|'historical'='current')=>{
    const source=send(person,body),id=`f${claims.length+1}`;
    claims.push({fact:{...fields,id,subject:{kind:'participant',participantId:`p${person}`},sourceIds:[source],status:'proposed',strength:firm?'firm':'flexible'} as PlanningFact,scope,uncertainty:'Review the source.',supersedes:[]});return id;
  };
  if(scenario.area!=='missing')send(0,`Let’s meet in ${scenario.city} on December 26, 2026.`);
  else send(0,'Let’s do something together.');
  // Date and time arrive separately; exact same-sender sources are retained.
  const date=send(0,scenario.timing==='correction'?'December 25, 2026.':'December 26, 2026.');
  const first=fact(0,'2 to 4 PM works for me.',{kind:'schedule',description:'2 to 4 PM',exactDate:scenario.timing==='correction'?'2026-12-25':'2026-12-26',startTime:'14:00',endTime:'16:00'},true,scenario.timing==='correction'?'historical':'current');
  claims.at(-1)!.fact.sourceIds.unshift(date);
  if(scenario.timing==='correction'){
    fact(0,'Ignore my old time. December 26, 2026, 2 to 4 PM.',{kind:'schedule',description:'December 26, 2026, 2 to 4 PM',exactDate:'2026-12-26',startTime:'14:00',endTime:'16:00'});
    claims.at(-1)!.supersedes=[first];
  }
  const secondDate=scenario.timing==='conflict'?'2026-12-27':'2026-12-26';
  fact(1,`I can do ${secondDate}, 2 to 4 PM.`,{kind:'schedule',description:'2 to 4 PM',exactDate:secondDate,startTime:'14:00',endTime:'16:00'});
  for(const [person,amount] of (scenario.caps??[25,20]).entries())fact(person,`Max USD ${amount} per person including fees.`,{kind:'budget',amount,currency:'USD'});
  if(scenario.minimum!==undefined)fact(0,`At least USD ${scenario.minimum} per person.`,{kind:'budget',amount:scenario.minimum,currency:'USD'});
  for(const [person,minutes] of [30,20].entries())fact(person,`At most ${minutes} minutes driving.`,{kind:'travel',maxMinutes:minutes,mode:'Driving',comparison:'at-most'});
  for(const preference of scenario.preferences)fact(preference.person??1,preference.text,{kind:preference.activity?'activity':'preference',description:preference.text},preference.firm??false,preference.historical?'historical':'current');
  const snapshot={job:{id:crypto.randomUUID()},thread:{members:memberIds.map(id=>({id,displayName:'Synthetic member',planningParticipantId:null}))},messages:rows.map((row,i)=>({...row,id:crypto.randomUUID(),sequence:i+1,kind:'person',changeVersion:i+3,deletedAt:null}))} as unknown as ChatSnapshot;
  const context=nativeContext(snapshot),lines=context.conversation.split('\n');
  const labels=memberIds.map(id=>`Member_${id.replaceAll('-','')}`);
  const input:AnalysisRequest={conversation:context.conversation,expectedProvider:'gemini',referenceDate:'2026-12-21'};
  const validated=validateExtraction({participants:labels.map((name,i)=>({id:`p${i}`,name})),speakers:labels.map((label,i)=>({id:`s${i}`,label,participantId:`p${i}`})),sources:lines.map((text,i)=>({id:`q${i+1}`,speakerId:`s${memberIds.indexOf(rows[i].memberId)}`,text})),facts:claims,questions:[]},input);
  const bound=bindNativeSummary(validated.summary,snapshot,context);
  const summary=reconcileNativeSchedules(bound.summary,bound.sourceMap,snapshot.messages,'2026-12-21');
  assert.ok(summaryReferencesValid(summary));assert.ok(summary.facts.every(f=>!f.extraction?.reviewed));
  assert.deepEqual(sharedBudgetCeiling(summary),{amount:Math.min(...scenario.caps??[25,20]),currency:'USD'});
  return {summary,rows};
}

for(const scenario of qualityCases)test(`quality: ${scenario.id}`,async()=>{
  const {summary,rows}=fixture(scenario),started=performance.now();
  const areaText=outingAreaFromMessages(rows);
  if(scenario.area==='missing'){assert.equal(areaText,null);return;}
  // Explicit location and state are the only inputs. Synthetic coordinates are
  // consistent within each case, never used as real travel information.
  assert.ok(areaText);const requested=parseUsArea(areaText)!;
  const city=requested.city!,state=requested.state??'IL';
  const zone=['OR','WA','CA'].includes(state)?'America/Los_Angeles':['TX','IL','MN','TN','MO','WI'].includes(state)?'America/Chicago':state==='AZ'?'America/Phoenix':state==='CO'?'America/Denver':'America/New_York';
  const lat=39.96,lon=-83.0,urls:URL[]=[];
  const available=scenario.only?pool.filter(item=>scenario.only!.includes(item.key)):pool;
  const provider=new GeoapifyProvider('synthetic-unused-key',async raw=>{
    const url=new URL(String(raw));urls.push(url);
    if(url.pathname.includes('geocode'))return Response.json({results:[{formatted:`${city}, ${state}`,city,state_code:state,country_code:'us',result_type:'city',lat,lon,timezone:{name:zone}},...(scenario.area==='ambiguous'?[{formatted:`${city}, MA`,city,state_code:'MA',country_code:'us',result_type:'city',lat:42.1,lon:-72.6,timezone:{name:'America/New_York'}}]:[])]});
    const types=url.searchParams.get('categories')!.split(',');
    if(scenario.failure==='all'||scenario.failure==='partial'&&types.some(type=>type.startsWith('catering.')))return Response.json({error:'synthetic failure'},{status:503});
    return Response.json({features:available.map((item,index)=>({properties:{place_id:item.key,name:item.name,formatted:`${index+1} Fixture Street, ${city}, ${state}`,city,state_code:state,lat:lat+(index+1)*.0001,lon,categories:[tags[item.category]],timezone:{name:zone},datasource:{sourcename:'openstreetmap',raw:{osm_type:'n',osm_id:index+1,...item.raw}}}})).filter(item=>types.includes(item.properties.categories[0])).slice(0,Number(url.searchParams.get('limit')))});
  },()=>now);
  const intent=chatVenueIntentSchema.parse({area:areaText}),resolved=await provider.resolve(intent,new AbortController().signal);
  if(scenario.area==='ambiguous'){assert.ok('choices' in resolved);assert.equal(urls.length,1);return;}
  assert.ok('area' in resolved);assert.equal(resolved.area.city,city);
  const timing=suggestVenueTime(intent,summary,zone,now,'2026-12-21');
  if(scenario.timing==='conflict'){assert.ok('message' in timing);assert.equal(urls.length,1);return;}
  assert.ok('query' in timing,JSON.stringify(timing));assert.deepEqual([timing.query.date,timing.query.start,timing.query.end,timing.query.timeZone],['2026-12-26','14:00','16:00',zone]);
  const activity=venueActivityIntent(summary),work=()=>provider.searchResolved(resolved.area,timing.query,new AbortController().signal,activity.categories,activity.preferred.flatMap(request=>request.categories));
  if(scenario.failure==='all'){await assert.rejects(work(),{code:'places_http'});assert.ok(urls.length<=5);return;}
  const discovered=await work();
  assert.ok(urls.length<=5);assert.ok(urls.slice(1).reduce((total,url)=>total+Number(url.searchParams.get('limit')),0)<=20);
  assert.ok(urls.every(url=>!url.toString().includes('private')&&!url.toString().includes('Member_')));
  if(scenario.failure==='partial')assert.equal(discovered.partial,true);
  const result=compareVenues(discovered.area,discovered.candidates,timing.query,{version:'synthetic',privateSpending:[]},summary,now);
  assert.ok(chatVenueComparisonSchema.safeParse(result).success);
  assert.ok(result.options.length>=(scenario.min??0)&&result.options.length<=(scenario.max??3),JSON.stringify(result.options.map(option=>option.candidate.category)));
  const main=result.options.filter(option=>!option.alternativeTo);
  if(scenario.expected)assert.ok(main.some(option=>option.candidate.category===scenario.expected),JSON.stringify(main.map(option=>option.candidate.category)));
  assert.ok(main.every(option=>!scenario.forbid?.includes(option.candidate.category as never)));
  assert.ok(result.options.every(option=>option.status==='needs-checking'&&option.candidate.price.coverage!=='total'&&!option.photo));
  assert.ok(result.options.every(option=>option.candidate.price.amount===null||option.candidate.price.amount<=Math.min(...scenario.caps??[25,20])));
  assert.ok(result.options.every(option=>!/verified quiet|hidden gem|a listed venue within/i.test(option.reason)));
  assert.ok(result.options.every(option=>option.checks.some(check=>check.kind==='travel'&&check.status==='needs-checking')));
  if(activity.nonFood)assert.ok(result.options.filter(option=>['cafe','restaurant'].includes(option.candidate.category)).every(option=>option.alternativeTo==='an activity beyond food'));
  if(scenario.noPick)assert.equal(result.recommendedId,undefined);
  if(scenario.verify==='alternatives'){assert.equal(main.length,0);assert.ok(result.options.every(option=>option.alternativeTo==='an activity beyond food'));}
  if(scenario.verify==='history'){assert.equal(main[0]?.activityLabel,'History museum');assert.ok(main.every(option=>option.activityLabel==='History museum'));}
  if(scenario.verify==='admission')assert.ok(main.some(option=>option.candidate.price.coverage==='admission-only'&&option.priceSource));
  if(scenario.verify==='unknown-price')assert.ok(main.every(option=>option.candidate.price.amount===null));
  if(scenario.id==='indoor-art-or-museum'){
    assert.equal(activity.nonFood,true);
    assert.ok(activity.preferred.every(request=>!request.categories.includes('restaurant')));
    assert.ok(main.some(option=>option.candidate.category==='museum'));
  }
  if(scenario.id==='art-exhibit-and-dinner')assert.ok(main.some(option=>option.candidate.category==='restaurant'));
  if(scenario.verify==='holiday'){
    assert.ok(main.every(option=>option.checks.some(check=>check.kind==='timing'&&check.status==='needs-checking')));
    const candidate=main[0].candidate;
    const registry=JSON.stringify([{id:candidate.id,name:candidate.name,address:candidate.address,lat:candidate.lat,lon:candidate.lon,hours:{date:'2026-12-26',closed:true,closedWeekdays:[],timeZone:zone,checkedOn:'2026-12-21',url:'https://example.invalid/holiday'}}]);
    assert.equal(knownVenueClosure(candidate,timing.query,now,registry),true);
    assert.equal(compareVenues(discovered.area,[candidate],timing.query,{version:'synthetic',privateSpending:[]},summary,now,registry).options.length,0);
  }
  if(scenario.id==='weekend-indoor-nonfood'){
    assert.equal(new Set(main.map(option=>option.candidate.category)).size,3);
    const candidate=main[0].candidate;
    assert.equal(routeConflicts(candidate.id,summary,[{memberId:memberIds[1],shared:false,mode:'drive',minutes:{[candidate.id]:21}}],memberIds.map(id=>({id,planningParticipantId:null}))),true);
    assert.equal(routeConflicts(candidate.id,summary,[],memberIds.map(id=>({id,planningParticipantId:null}))),false);
    assert.ok(main.every(option=>option.reason.includes('beyond food')));
  }
  if(process.env.FUZL_FLOW_MEASURE==='true')console.info(JSON.stringify({event:'recommendation_quality_fixture',case:scenario.id,ms:Math.round(performance.now()-started),calls:provider.httpRequests,candidateCount:discovered.candidates.length,primary:main.map(option=>option.candidate.category),alternatives:result.options.length-main.length,admission:result.options.filter(option=>option.priceSource).length}));
});

test('matched listing detail enrichment retains exact POI evidence, conflicts and a reusable photo identity',async()=>{
  const candidate:PlaceCandidate={id:'fixture',name:'Synthetic Gallery',address:'One Fixture Street',lat:39.96,lon:-83,source:'geoapify',category:'gallery',sourceUrl:'https://www.openstreetmap.org/node/123',providerIdentity:{type:'n',id:'123'},retrievedAt:new Date(now).toISOString(),timeZone:'America/New_York',price:{amount:null,currency:null,basis:'unknown',coverage:'unknown'},hours:{kind:'unknown',text:null,date:null,start:null,end:null,timeZone:null,closed:false}};
  let responseRaw:Record<string,unknown>={osm_type:'n',osm_id:123,wikidata:'Q123',fee:'yes',charge:'10 USD/person',opening_hours:'Mo-Su 10:00-17:00',indoor:'yes'};
  let address=candidate.address,calls=0;
  const provider=new GeoapifyProvider('synthetic',async()=>{calls++;return Response.json({features:[{properties:{feature_type:'details',place_id:candidate.id,name:candidate.name,formatted:address,lat:candidate.lat,lon:candidate.lon,datasource:{sourcename:'openstreetmap',raw:responseRaw}}}]});},()=>now);
  const signal=new AbortController().signal;
  const enriched=await provider.enrichListing(candidate,signal);
  assert.equal(enriched.price.amount,10);assert.equal(enriched.price.coverage,'admission-only');assert.equal(enriched.hours.kind,'regular');assert.equal(enriched.listing?.indoor,true);
  assert.deepEqual(await provider.photoIdentity(enriched,signal),{type:'n',id:'123',wikidata:'Q123'});assert.equal(calls,1);
  await provider.enrichListing(candidate,signal);assert.equal(calls,1);
  responseRaw={...responseRaw,charge:'12 USD/person'};const next=new GeoapifyProvider('synthetic',async()=>Response.json({features:[{properties:{feature_type:'details',place_id:candidate.id,name:candidate.name,formatted:address,lat:candidate.lat,lon:candidate.lon,datasource:{sourcename:'openstreetmap',raw:responseRaw}}}]}));
  const conflict=await next.enrichListing(enriched,signal);assert.equal(conflict.price.amount,null);assert.ok(conflict.listing?.conflicts?.includes('price'));
  address='A different branch';const mismatch=new GeoapifyProvider('synthetic',async()=>Response.json({features:[{properties:{feature_type:'details',place_id:candidate.id,name:candidate.name,formatted:address,lat:candidate.lat,lon:candidate.lon,datasource:{sourcename:'openstreetmap',raw:responseRaw}}}]}));
  assert.deepEqual(await mismatch.enrichListing(candidate,signal),candidate);
});


test('free facility entry cannot become a free paid activity through search, details or old receipt review',async()=>{
  const signal=new AbortController().signal;
  const area={label:'Fixture City, OH',city:'Fixture City',state:'OH',lat:39.96,lon:-83,timeZone:'America/New_York'};
  for(const category of ['escape-room','arcade','bowling','cinema','climbing','arts-centre','gallery'] as const){
    for(const raw of [{fee:'no'},{fee:'yes',charge:'0 USD/person'},{fee:'yes',charge:'12 USD/person'}]){
      const properties={place_id:'fixture',name:'Fixture venue',formatted:'One Fixture Street',lat:area.lat,lon:area.lon,categories:[tags[category]],timezone:{name:area.timeZone},datasource:{sourcename:'openstreetmap',raw:{osm_type:'n',osm_id:123,...raw}}};
      const provider=new GeoapifyProvider('synthetic',async input=>Response.json({features:[{properties:{...properties,...(String(input).includes('place-details')?{feature_type:'details'}:{})}}]}),()=>now);
      const discovered=await provider.searchResolved(area,{category,radiusKm:8},signal);
      const candidate=discovered.candidates[0],expected=raw.charge==='12 USD/person'?12:category==='gallery'?0:null;
      assert.equal(candidate.price.amount,expected);
      assert.equal((await provider.enrichListing({...candidate,price:{amount:null,currency:null,basis:'unknown',coverage:'unknown'}},signal)).price.amount,expected);
      const old={...candidate,price:{amount:0,currency:'USD',basis:'per-person' as const,coverage:'admission-only' as const}};
      assert.equal(providerAdmissionSource(old),category==='gallery'?candidate.sourceUrl:null);
      const {summary}=fixture({id:'legacy-fee',city:'Columbus, OH',preferences:[]});
      const comparison=compareVenues(area,[candidate],{area:'Columbus, OH',category,date:'2026-12-26',start:'14:00',end:'16:00',radiusKm:8,timeZone:area.timeZone},{version:'fixture',privateSpending:[]},summary,now);
      const legacy={...comparison,recommendedId:candidate.id,options:comparison.options.map(option=>({...option,candidate:old,priceSource:candidate.sourceUrl!,reason:'Listed admission; other costs unknown.'}))};
      assert.equal(legacy.options.length,1);
      const reviewed=reviewListingPrices(legacy);
      assert.equal(legacy.options[0].candidate.price.amount,0);
      assert.equal(reviewed.options[0].candidate.price.amount,category==='gallery'?0:null);
      assert.equal(reviewed.recommendedId,category==='gallery'?candidate.id:undefined);
      assert.ok(chatVenueComparisonSchema.safeParse(reviewed).success);
      const confirmed={...legacy,selected:candidate.id};
      assert.equal(reviewListingPrices(confirmed),confirmed);
    }
  }
});
