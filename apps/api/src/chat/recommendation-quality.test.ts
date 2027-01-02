import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chatVenueIntentSchema,chatVenueComparisonSchema,emptyAccountPreferenceValues,parseUsArea,sharedBudgetCeiling,suggestVenueTime,unknownPrice,venueActivityIntent,summaryReferencesValid,workKey} from '@fuzl/planning';
import type {AccountPreferenceValues,AnalysisRequest,PlanningFact,PlanningSummary,PlaceCandidate,TravelContext} from '@fuzl/planning';
import {validateExtraction} from '../extraction/validate.js';
import {GeoapifyProvider} from '../places/provider.js';
import {bindNativeSummary,nativeContext} from './planning.js';
import {reconcileNativeSchedules} from './schedule-corrections.js';
import {outingAreaFromMessages} from './outing-area.js';
import {compareVenues,knownVenueClosure,routeConflicts,providerAdmissionSource,reviewListingPrices} from './venues.js';
import {pool,qualityCases,tags} from './recommendation-quality-fixtures.js';
import type {QualityCase} from './recommendation-quality-fixtures.js';
import type {ChatSnapshot} from './store.js';
import type {SearchContext} from '../places/store.js';
import {personalVenueFit} from './personal-fit.js';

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
  const personalized=compareVenues(discovered.area,discovered.candidates,timing.query,{version:'synthetic',privateSpending:[]},summary,now,undefined,undefined,summary,[
    saved(0,{activities:['restaurant','park'],discovery:'new'}),saved(1,{activities:['gallery','museum'],discovery:'familiar'}),
  ]);
  assert.ok(chatVenueComparisonSchema.safeParse(personalized).success);
  assert.ok(personalized.options.length>=(scenario.min??0)&&personalized.options.length<=(scenario.max??3));
  const personalizedPrimary=personalized.options.filter(option=>!option.alternativeTo);
  if(scenario.expected)assert.ok(personalizedPrimary.some(option=>option.candidate.category===scenario.expected), 'Saved defaults preserve the requested activity');
  assert.ok(personalizedPrimary.every(option=>!scenario.forbid?.includes(option.candidate.category as never)));
  assert.ok(personalized.options.every(option=>option.status==='needs-checking'&&option.candidate.price.coverage!=='total'));
  assert.ok(personalized.options.every(option=>option.candidate.price.amount===null||option.candidate.price.amount<=Math.min(...scenario.caps??[25,20])));
  if(scenario.noPick)assert.equal(personalized.recommendedId,undefined);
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

const saved=(person:number,values:Partial<AccountPreferenceValues>)=>({participantId:memberIds[person],values:{...emptyAccountPreferenceValues,...values}});
const rankingArea={label:'Fixture City, OH',city:'Fixture City',state:'OH',lat:39.96,lon:-83,timeZone:'America/New_York'};
const rankingQuery={area:rankingArea.label,category:'any' as const,date:'2026-12-26',start:'14:00',end:'16:00',radiusKm:8,timeZone:rankingArea.timeZone};
const listing=(id:string,category:PlaceCandidate['category']):PlaceCandidate=>({id,category,name:`Fixture Venue ${id}`,address:`${id} Fixture St`,source:'geoapify',sourceUrl:`https://example.invalid/venue/${id}`,lat:rankingArea.lat,lon:rankingArea.lon,retrievedAt:new Date(now).toISOString(),price:unknownPrice,hours:{kind:'unknown',text:null,date:null,start:null,end:null,timeZone:null,closed:false}});
const rankingContext:SearchContext={version:'fixture',privateSpending:[]};
const order=(result:ReturnType<typeof compareVenues>)=>result.options.map(option=>option.candidate.id);

test('equal-weight saved interests find common ground, and current outing choices override conflicting defaults',()=>{
  const candidates=[listing('a','gallery'),listing('b','park'),listing('c','museum'),listing('d','cafe')];
  const {summary}=fixture({id:'open-ranking',city:rankingArea.label,preferences:[]});
  const compare=(profiles:ReturnType<typeof saved>[], facts=summary, query=rankingQuery)=>compareVenues(rankingArea,candidates,query,rankingContext,facts,now,undefined,undefined,facts,profiles);
  const profiles=[saved(0,{activities:['gallery','museum']}),saved(1,{activities:['park','museum']})];
  const personalized=compare(profiles);
  assert.deepEqual(order(compare([])),['a','b','c']);
  assert.deepEqual(order(personalized),['c','a','b']);
  assert.deepEqual(compare([...profiles].reverse()),personalized);
  assert.equal(personalized.recommendedId,undefined);
  assert.equal(JSON.stringify(personalized).includes('travelLimitMinutes'),false);
  const current=fixture({id:'one-off-activity',city:rankingArea.label,preferences:[{text:'Let’s go to a park this time.',activity:true}]}).summary;
  assert.deepEqual(order(compare(profiles,current)),['b']);
  const historical=fixture({id:'earlier-activity',city:rankingArea.label,preferences:[{text:'Let’s go to a park this time.',activity:true,historical:true}]}).summary;
  assert.deepEqual(order(compare(profiles,historical)),order(personalized));
  assert.deepEqual(order(compare([saved(0,{activities:'unknown',spending:'unknown'}),saved(1,{discovery:'balanced'})])),order(compare([])));
});

test('spending ranges are flexible and admission alone cannot prove affordability under a firm ceiling',()=>{
  const candidates=[listing('a','gallery'),listing('b','museum'),listing('c','bowling'),listing('d','cafe'),listing('e','park'),listing('f','arcade')];
  const {summary}=fixture({id:'budget-ranking',city:rankingArea.label,preferences:[]});
  const registry=JSON.stringify(candidates.filter(candidate=>candidate.id!=='e').map((candidate,i)=>({id:candidate.id,name:candidate.name,address:candidate.address,lat:candidate.lat,lon:candidate.lon,
    price:{amount:[12,18,24,17,26][i],currency:'USD',coverage:i===2||i===3?'admission-only':'total',checkedOn:'2026-12-21',url:candidate.sourceUrl}})));
  const savedRange=[saved(0,{spending:{minimum:15,maximum:20,currency:'USD'}})];
  const noCaps={...summary,facts:summary.facts.filter(fact=>fact.kind!=='budget')};
  const compare=(facts:typeof summary,profiles:ReturnType<typeof saved>[] = savedRange, subset = candidates)=>compareVenues(rankingArea,subset,rankingQuery,rankingContext,facts,now,registry,undefined,facts,profiles);
  assert.deepEqual(order(compare(noCaps,[],candidates.slice(0,2))),['a','b']);
  assert.deepEqual(order(compare(noCaps,savedRange,candidates.slice(0,2))),['b','a']);
  assert.ok(compare(noCaps,savedRange,candidates.slice(2,4)).options.some(option=>option.candidate.id==='c'), 'Usual limits do not exclude a known higher mandatory cost');
  const firm=compare(summary);
  assert.ok(!order(firm).includes('c'), 'Known mandatory admission alone exceeds the current firm ceiling');
  assert.deepEqual(order(compare(summary,savedRange,candidates.slice(-1))),[], 'A known all-in cost over the ceiling is ineligible');
  assert.deepEqual(order(compare(summary,savedRange,candidates.slice(0,2))),['a','b'], 'Current explicit caps replace usual spending guidance for this outing');
  const partial=compare(summary,savedRange,candidates.slice(2));
  assert.deepEqual(order(partial),['d','e']);
  assert.equal(partial.options[0].candidate.price.coverage,'admission-only');
  assert.equal(partial.options[1].candidate.price.amount,null);
  assert.ok(partial.options.every(option=>option.status==='needs-checking'&&option.checks.some(check=>check.kind==='budget'&&check.status==='needs-checking')));
  const oneOff=fixture({id:'one-off-budget',city:rankingArea.label,preferences:[],caps:[25,13]}).summary;
  oneOff.facts=oneOff.facts.filter(fact=>fact.kind!=='budget'||fact.amount===13).map(fact=>fact.kind==='budget'?{...fact,strength:'flexible'}:fact);
  assert.deepEqual(order(compare(oneOff,savedRange,candidates.slice(0,2))),['a','b'], 'A current explicit preference takes precedence even from an account with no saved profile');
  const neutral=fixture({id:'unknown-saved-budget',city:rankingArea.label,preferences:[],minimum:17}).summary;
  neutral.facts=neutral.facts.filter(fact=>fact.kind!=='budget'||fact.amount===17).map(fact=>fact.kind==='budget'?{...fact,strength:'flexible'}:fact);
  assert.deepEqual(compare(neutral,[saved(0,{activities:'unknown',spending:'unknown'})],candidates.slice(0,2)),compare(neutral,[],candidates.slice(0,2)));
});

test('new and familiar use exact group history and a one-time discovery request takes precedence',()=>{
  const candidates=[listing('a','gallery'),listing('b','museum'),listing('c','park')];
  const {summary}=fixture({id:'discovery-ranking',city:rankingArea.label,preferences:[]});
  const [first,last]=[candidates[0].sourceUrl!,candidates[2].sourceUrl!];
  const context={...rankingContext,visitHistory:{sourceUrls:[first,last],uncertain:false},memories:[{sourceUrl:last,takeaway:'Synthetic approved feedback',sentiment:'positive' as const,date:'2026-12-10'}]};
  const compare=(profiles:ReturnType<typeof saved>[], facts=summary, useContext=context)=>compareVenues(rankingArea,candidates,rankingQuery,useContext,facts,now,undefined,undefined,facts,profiles);
  assert.equal(order(compare([saved(0,{discovery:'new'})]))[0],'b');
  assert.equal(order(compare([saved(0,{discovery:'familiar'})]))[0],'c');
  const uncertain={...context,visitHistory:{sourceUrls:[],uncertain:true},memories:[]};
  assert.deepEqual(compare([saved(0,{discovery:'new'})],summary,uncertain),compare([],summary,uncertain));
  const oneOff=fixture({id:'discovery-once',city:rankingArea.label,preferences:[{text:'Let’s pick somewhere new this time.'}]}).summary;
  const defaultFamiliar=[saved(0,{discovery:'familiar'})];
  assert.deepEqual(compare(defaultFamiliar,oneOff),compare([],oneOff));
  assert.equal(order(compare(defaultFamiliar))[0],'c');
  assert.ok(!JSON.stringify(compare(defaultFamiliar)).includes('Synthetic approved feedback'));
});

test('private fit applies only the viewer’s one-off instructions and keeps incomplete evidence unknown', async t=>{
  const candidates=[listing('a','gallery'),listing('b','museum'),listing('c','park')];
  const {summary}=fixture({id:'private-fit',city:rankingArea.label,caps:[25,20],preferences:[
    {text:'I would prefer a museum this time.',activity:true,person:1},
    {text:'Let’s find somewhere new this time.',person:1},
  ]});
  const rows = candidates.slice(0,2).map((candidate,i)=>({id:candidate.id,name:candidate.name,address:candidate.address,lat:candidate.lat,lon:candidate.lon,
    price:{amount:[22,15][i],currency:'USD',coverage:i===0?'total':'admission-only',checkedOn:'2026-12-21',url:candidate.sourceUrl}}));
  const original=process.env.FUZL_VENUE_EVIDENCE_JSON;
  t.after(()=>{if(original===undefined)delete process.env.FUZL_VENUE_EVIDENCE_JSON;else process.env.FUZL_VENUE_EVIDENCE_JSON=original;});
  process.env.FUZL_VENUE_EVIDENCE_JSON=JSON.stringify(rows);
  // Use the unconstrained shared options to also exercise current requirements
  // changing on a retained plan. Price coverage and venue IDs come from real comparison code.
  const comparison=compareVenues(rankingArea,candidates,rankingQuery,{...rankingContext,visitHistory:{sourceUrls:[candidates[0].sourceUrl!],uncertain:false}},
    {...summary,facts:[]},now);
  const values=saved(0,{activities:['gallery'],spending:{minimum:5,maximum:10,currency:'USD'},travelLimitMinutes:5,discovery:'familiar'}).values;
  const viewer=(person:number,mode:'drive'|'walk',at=now)=>personalVenueFit(comparison,summary,[memberIds[person]],values,
    {memberId:memberIds[person],mode,shared:false,minutes:{a:21,b:null}},at,async()=>({sourceUrls:[candidates[0].sourceUrl!],uncertain:false}));
  const statuses=(view:Awaited<ReturnType<typeof viewer>>,id:string)=>Object.fromEntries(view.find(option=>option.optionId===id)!.rows.map(row=>[row.kind,row.status]));
  const organizer=await viewer(0,'drive'),member=await viewer(1,'drive');
  assert.deepEqual(statuses(organizer,'a'),{activity:'match',spending:'match',travel:'match',discovery:'match'});
  assert.deepEqual(statuses(member,'a'),{activity:'conflict',spending:'conflict',travel:'conflict',discovery:'conflict'});
  assert.deepEqual(statuses(member,'b'),{activity:'match',spending:'unknown',travel:'unknown',discovery:'unknown'});
  assert.equal(statuses(await viewer(1,'walk'),'a').travel,'unknown');
  assert.equal(statuses(await viewer(0,'drive',now+8*86400000),'a').spending,'unknown');
  assert.equal(statuses(organizer,'c').spending,'unknown');
  assert.equal(comparison.options.find(option=>option.candidate.id==='a')!.candidate.hours.kind,'unknown');
  assert.ok(!/22|25|minutes|prefer a museum/i.test(organizer.flatMap(option=>option.rows).map(row=>row.detail).join(' ')));
  assert.ok(!JSON.stringify(comparison).includes('personalFit'));
});

test('usual travel affects comparable reviewed routes only, with no estimate or preference disclosed',()=>{
  const candidates=[listing('a','gallery'),listing('b','museum')];
  const {summary}=fixture({id:'travel-ranking',city:rankingArea.label,preferences:[]});
  const noTravel={...summary,facts:summary.facts.filter(fact=>fact.kind!=='travel')};
  const window={date:rankingQuery.date,start:rankingQuery.start,end:rankingQuery.end,timeZone:rankingQuery.timeZone,allDay:false};
  const scope:TravelContext['scope']={mode:'everyone',attendeeCount:2,roster:memberIds.map(id=>({id,name:'Synthetic participant',availability:'confirmed',selected:true,evidence:'opt-in'})),window,expiresAt:null,reviewed:true,key:'a'.repeat(64)};
  const travel:TravelContext={scope,now,outings:[],setup:{mode:'walking',basis:'one-way',reviewed:true,mappings:[],estimates:candidates.map((candidate,i)=>({key:workKey(candidate),address:candidate.address!,window,checkedOn:'2026-12-21',sourceUrl:'https://example.invalid/private-route',minutes:memberIds.map((participantId,j)=>({participantId,minutes:j===0?[38,12][i]:16}))}))}};
  const compare=(profiles:ReturnType<typeof saved>[], facts:PlanningSummary=noTravel, useTravel:TravelContext=travel)=>compareVenues(rankingArea,candidates,rankingQuery,{...rankingContext,travel:useTravel},facts,now,undefined,undefined,facts,profiles);
  const walker=[saved(0,{travelMode:'walk',travelLimitMinutes:23})];
  assert.deepEqual(order(compare(walker)),['b','a']);
  assert.deepEqual(order(compare(walker,summary)),order(compare([],summary)), 'Current outing drive instruction overrides usual walking');
  assert.deepEqual(order(compare(walker,noTravel,{...travel,now:now+8*86400000})),order(compare([])));
  assert.deepEqual(order(compare([saved(0,{travelMode:'bicycle',travelLimitMinutes:23})])),order(compare([])));
  const output=JSON.stringify(compare(walker));
  assert.doesNotMatch(output,/private-route|travelLimitMinutes|account-settings/);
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
