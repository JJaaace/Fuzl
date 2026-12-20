import assert from 'node:assert/strict';import {test} from 'node:test';
import {emptySummary,suggestVenueTime,chatVenueIntentSchema,venueActivityIntent,venueActivityMatch,summaryReferencesValid,selectRelevantVenues,demoPlaces,assessPlaces,chatPlanResultSchema} from '@fuzl/planning';
import type {PlanningFact} from '@fuzl/planning';
import {reconcileNativeSchedules} from './schedule-corrections.js';import {mergeNativeSummary} from './summary.js';import {validateExtraction} from '../extraction/validate.js';
const intentQuery=()=>({area:'Boston, MA',radiusKm:8,category:'any' as const});
const now=Date.parse('2026-12-19T14:50:09Z'),intent=chatVenueIntentSchema.parse({area:'Boston, MA',timeZone:'America/New_York'});
// Deidentified sequence/validated fields from the Dec19 receipt: old guest differs
// from both accounts. Preserve separate casual date/time messages and the own-time correction.
function fixture(){
 const s=emptySummary();s.participants=['guest','a','b'].map(id=>({id,name:id}));s.speakers=s.participants.map(p=>({id:'csp-'+p.id,label:p.id,participantId:p.id}));
 const lines:[number,string,string][]=[[2,'guest','A museum on December 19, 2026 before 2 PM Eastern. My firm budget is USD 25 per person.'],[4,'guest','A history museum on December 19, 2026 from 12:30 to 1:30 PM Eastern could be fun.'],[7,'a','I am free dec 26'],[8,'a','Maybe a history museum'],[9,'b','That sounds good'],[10,'b','Somewhere quiet'],[11,'a','Change my time to 12:30 to 1:30 pm'],[12,'a','Okay'],[13,'a','Not booked'],[14,'b','dec 26 from 12:30 to 1:30 pm, ignore my old time'],[15,'b','I do not know which museum']];
 s.sources=lines.map(([sequence,id,text])=>({id:'cs-'+sequence,speakerId:'csp-'+id,text:`${id}: ${text}`}));
 const messages=lines.map(([sequence,memberId])=>({id:'message-'+sequence,memberId,sequence})),map=Object.fromEntries(lines.map(([sequence])=>['cs-'+sequence,'message-'+sequence]));
 const make=(id:string,who:string,sourceIds:string[],date:string|null,start:string|null,end:string|null,scope:'current'|'historical'='current'):PlanningFact=>({id:'cf-'+id,kind:'schedule',subject:{kind:'participant',participantId:who},sourceIds,status:'tentative',strength:'firm',description:null,exactDate:date,startTime:start,endTime:end,extraction:{reviewed:false,reportedStatus:'tentative',scope,supersedes:[],uncertainty:'Synthetic source-backed candidate.'}});
 s.facts=[make('guest-old','guest',['cs-2'],'2026-12-19',null,'14:00'),make('guest-copy','guest',['cs-4'],'2026-12-19','12:30','13:30','historical'),make('a','a',['cs-7','cs-11'],null,'12:30','13:30'),make('b','b',['cs-14'],null,'12:30','13:30'),{id:'cf-budget',kind:'budget',subject:{kind:'participant',participantId:'guest'},sourceIds:['cs-2'],status:'proposed',strength:'firm',amount:25,currency:'USD'}];
 return{s,messages,map,make};
}
test('actual split-message sequence no longer borrows December19 for two accounts saying December26; unrelated guest availability and budget survive',()=>{
 const {s,map,messages}=fixture(),value=reconcileNativeSchedules(s,map,messages,'2026-12-19');
 const result=suggestVenueTime(intent,value,'America/New_York',now);
 assert.ok('message' in result);assert.match(result.message,/2026-12-19.*2026-12-26/);
 assert.match(result.message,/guest.*2026-12-19.*a.*2026-12-26/);
 assert.equal(result.availability?.find(row=>row.participantId==='a')?.dates[0].date,'2026-12-26');
 chatPlanResultSchema.parse({summary:value,suggestions:[],usedMessages:messages.length,followUp:result.message,venues:{kind:'choose-time',...result}});
 assert.deepEqual(value.facts.find(f=>f.id==='cf-guest-old'),s.facts[0]);assert.deepEqual(value.facts.find(f=>f.kind==='budget'),s.facts.at(-1));
 assert.equal(s.facts.filter(f=>f.kind==='schedule'&&f.exactDate===null).length,2,'No inferred year becomes a canonical exact-date fact');assert.ok(summaryReferencesValid(value));
 assert.match(('message' in suggestVenueTime({...intent,date:'2026-12-26'},value,'America/New_York',now)?(suggestVenueTime({...intent,date:'2026-12-26'},value,'America/New_York',now) as {message:string}).message:''),/firm availability/,'Refine cannot bypass someone else’s firm date');
});
test('yearless month/day can propose the reference year while facts stay unknown, and an explicit own correction retires only that sender’s earlier schedule',()=>{
 const {s,map,messages,make}=fixture();s.facts=s.facts.filter(f=>f.kind!=='schedule'||f.subject.kind==='participant'&&f.subject.participantId!=='guest');
 s.sources.find(source=>source.id==='cs-9')!.text='b: My old availability was December 19, 2026 from 10 AM to 11 AM';
 s.facts.unshift(make('b-old','b',['cs-9'],'2026-12-19','10:00','11:00'));
 const value=reconcileNativeSchedules(s,map,messages,'2026-12-19'),result=suggestVenueTime(intent,value,'America/New_York',now);
 assert.ok('query' in result);assert.equal(result.query.date,'2026-12-26');assert.equal(result.query.start,'12:30');assert.equal(result.query.end,'13:30');assert.equal(result.query.timeZone,'America/New_York');assert.match(result.timingNote!,/Year 2026 proposed/);
 assert.equal(value.facts[0].extraction?.scope,'historical');assert.ok(value.facts.find(f=>f.id==='cf-b')?.extraction?.supersedes.includes('cf-b-old'));
 assert.equal(value.facts.find(f=>f.id==='cf-a')?.extraction?.scope,'current');assert.deepEqual(value.facts.find(f=>f.kind==='budget'),s.facts.at(-1));
 assert.ok(value.facts.filter(f=>f.id==='cf-a'||f.id==='cf-b').every(f=>f.kind==='schedule'&&f.exactDate===null));
 const ambiguous=structuredClone(value);ambiguous.sources.find(source=>source.id==='cs-7')!.text='a: Maybe Friday';ambiguous.sources.find(source=>source.id==='cs-14')!.text='b: Maybe Friday';for(const f of ambiguous.facts)if(f.kind==='schedule'&&f.extraction?.scope==='current')f.description='Maybe Friday';assert.ok('message' in suggestVenueTime(intent,ambiguous,'America/New_York',now));
});
test('speaker/participant equivalence refreshes own current claims but incoming historical-only facts cannot erase another active identity’s existing firm window',()=>{
 const {s}=fixture(),previous=structuredClone(s);previous.facts=[{...s.facts[0],subject:{kind:'speaker',speakerId:'csp-guest'}}];
 const incoming=structuredClone(s);incoming.facts=incoming.facts.filter(f=>f.id!=='cf-guest-old');
 const value=mergeNativeSummary(previous,incoming);assert.equal(value.facts.find(f=>f.id==='cf-guest-old')?.extraction?.scope,'current');
 incoming.facts.push({...s.facts[0],id:'cf-new-guest'});assert.equal(mergeNativeSummary(previous,incoming).facts.find(f=>f.id==='cf-guest-old')?.extraction?.scope,'historical');
});
test('full-date source validation stays strict: a missing year never silently becomes a confirmed December26 fact',()=>{
 const text='Alex: Available dec 26 from 12:30 to 1:30 pm, ignore my old time';
 const output={participants:[{id:'a',name:'Alex'}],speakers:[{id:'speaker',label:'Alex',participantId:'a'}],sources:[{id:'q',speakerId:'speaker',text}],questions:[],facts:[{fact:{id:'date',kind:'schedule',subject:{kind:'participant',participantId:'a'},sourceIds:['q'],status:'tentative',strength:'firm',description:null,exactDate:'2026-12-26',startTime:'12:30',endTime:'13:30'},scope:'current',uncertainty:'Year requires a proposal.',supersedes:[]}]};
 const result=validateExtraction(output,{conversation:text,referenceDate:'2026-12-19'});assert.equal((result.summary.facts[0] as {exactDate:null}).exactDate,null);assert.ok(result.warnings.some(w=>w.includes('date was removed')));assert.equal(result.summary.facts[0].extraction?.reviewed,false);
});
test('broad museum acknowledgements cannot make Museum of Illusions a primary history-museum match; permitted alternatives must still satisfy firm museum requirements',()=>{
 const {s}=fixture();const add=(id:string,text:string,strength:'firm'|'flexible')=>s.facts.push({id:'cf-'+id,kind:'activity',description:text,subject:{kind:'participant',participantId:'a'},sourceIds:['cs-8'],status:'proposed',strength});
 add('broad','Museum','firm');add('history','History museum','flexible');add('reply','Any museum','flexible');
 const illusion={category:'museum',name:'Museum of Illusions Boston'} as Parameters<typeof venueActivityMatch>[0];let intent=venueActivityIntent(s);assert.equal(intent.label,'history museum');assert.equal(venueActivityMatch(illusion,intent),'excluded');
 const query={...intentQuery(),date:null,start:null,end:null,timeZone:null},found=demoPlaces(query,new Date(now).toISOString());assert.ok(!('choices' in found));
 const options=assessPlaces([{...found.candidates[0],id:'illusions',sourceUrl:null,category:'museum',name:illusion.name},{...found.candidates[0],id:'history',sourceUrl:null,category:'museum',name:'History Museum'}],found.area,query,emptySummary()).ranked!;
 assert.deepEqual(selectRelevantVenues(options,intent).map(item=>item.candidate.id),['history'],'Return one relevant result rather than padding with a different museum type');
 add('alternatives','History museum, open to other ideas','flexible');intent=venueActivityIntent(s);assert.equal(venueActivityMatch(illusion,intent),'alternative');assert.equal(venueActivityMatch({category:'cafe',name:'A café'} as typeof illusion,intent),'excluded');
 assert.equal(selectRelevantVenues(options,intent).find(item=>item.candidate.id==='illusions')?.alternativeTo,'history museum');
});


test('named availability review stays inside the existing response limits for many long duplicate names',()=>{
 const {s}=fixture();for(const person of s.participants)person.name='A very long duplicated participant name that should remain distinct';
 const result=suggestVenueTime(intent,s,'America/New_York',now);assert.ok('message' in result);assert.ok(result.message.length<=250);assert.equal(new Set(result.availability!.map(row=>row.participantId)).size,3);
 chatPlanResultSchema.parse({summary:s,suggestions:[],usedMessages:12,followUp:result.message,venues:{kind:'choose-time',...result}});
});


test('large shared availability review remains contract-valid without dropping source facts',()=>{
 const s=emptySummary();s.participants=Array.from({length:20},(_,i)=>({id:'person-'+i,name:'A very long duplicate name shared by many people'}));s.speakers=s.participants.map(p=>({id:'speaker-'+p.id,label:p.name??'Participant',participantId:p.id}));
 for(const [i,p] of s.participants.entries())for(let d=20;d<23;d++){const id=`${i}-${d}`,date=`2026-12-${d}`;s.sources.push({id:'source-'+id,speakerId:'speaker-'+p.id,text:`Available ${date} from 12:30 to 13:30.`});s.facts.push({id:'fact-'+id,kind:'schedule',subject:{kind:'participant',participantId:p.id},sourceIds:['source-'+id],status:'tentative',strength:'firm',description:null,exactDate:date,startTime:'12:30',endTime:'13:30'});}
 const choice=suggestVenueTime(intent,s,'America/New_York',now);assert.ok('message' in choice);assert.equal(choice.availability?.length,60);assert.ok(choice.message.length<=250);chatPlanResultSchema.parse({summary:s,suggestions:[],usedMessages:12,followUp:choice.message,venues:{kind:'choose-time',...choice}});
});

test('separate own date/time messages and a budget reminder retain original numeric evidence and preserve explicit Refine December20',()=>{
 const {s,map,messages}=fixture();
 // Keep three identities; the reminder must not replace the numeric statement.
 s.sources.push({id:'cs-reminder',speakerId:'csp-guest',text:'guest: Keep our prior spending limits.'});
 s.facts.find(f=>f.kind==='budget')!.sourceIds.push('cs-reminder');
 const reconciled=reconcileNativeSchedules(s,map,messages,'2026-12-20');
 const cap=reconciled.facts.find(f=>f.kind==='budget');assert.ok(cap?.kind==='budget');
 assert.equal(cap.amount,25);assert.equal(cap.currency,'USD');assert.ok(cap.sourceIds.includes('cs-2'));
 assert.ok(reconciled.sources.find(source=>source.id==='cs-2')!.text.includes('USD 25'));
 const forced=suggestVenueTime({...intent,date:'2026-12-20',start:'12:30',end:'13:30'},reconciled,'America/New_York',Date.parse('2026-12-20T12:00:00Z'));
 assert.ok('message' in forced);assert.match(forced.message,/2026-12-20 conflicts/,'Organizer deliberately choosing Dec20 is not a reset; other firm dates still apply');
 const withoutOtherDate=structuredClone(reconciled);withoutOtherDate.facts=withoutOtherDate.facts.filter(f=>f.kind!=='schedule');
 const selected=suggestVenueTime({...intent,date:'2026-12-20',start:'13:00',end:'14:00'},withoutOtherDate,'America/New_York',Date.parse('2026-12-20T12:00:00Z'));
 assert.ok('query' in selected);assert.equal(selected.query.date,'2026-12-20');assert.equal(selected.query.start,'13:00','Explicit 1 PM is not moved');
 assert.ok(summaryReferencesValid(reconciled));
});
