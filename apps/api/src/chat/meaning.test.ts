import assert from 'node:assert/strict';
import {test} from 'node:test';
import {emptySummary,normalizeNativeMeaning,nativeNames,budgetMeaning,sharedBudgetCeiling,budgetCheck,sourceDisplayText,planningBudget} from '@fuzl/planning';
const a='d1111111-1111-4111-8111-111111111111',b='d2222222-2222-4222-8222-222222222222';
function fixture(){
 const s=emptySummary();s.participants=[{id:a,name:'Alex'},{id:b,name:'Sam'}];s.speakers=s.participants.map(p=>({id:`csp-${p.id}`,participantId:p.id,label:`Member_${p.id.replaceAll('-','')}`}));
 s.sources=s.speakers.map((sp,i)=>({id:`cs-${i}`,speakerId:sp.id,text:`${sp.label}: ${JSON.stringify(`My firm budget is USD ${i?20:25} per person.`)}`}));
 s.facts=s.participants.map((p,i)=>({id:`cf-${i}`,kind:'budget',amount:i?20:25,currency:'USD',subject:{kind:'participant',participantId:p.id},strength:'firm',status:'conflicting',sourceIds:[`cs-${i}`],extraction:{reviewed:false,reportedStatus:'conflicting',scope:'current',uncertainty:'Different budget amounts.',supersedes:[]}}));
 s.questions=[{id:'conflict',kind:'conflict',text:`Different maximums between ${s.speakers[0].label} and ${s.speakers[1].label}.`,relatedFactIds:s.facts.map(f=>f.id),resolution:null}];return s;
}
test('different personal maximums are compatible; raw identity labels map exactly and sources stay immutable',()=>{
 const original=fixture(),before=structuredClone(original),result=normalizeNativeMeaning(original,[{id:a,displayName:'Alex'},{id:b,displayName:'Sam'}]);
 assert.deepEqual(original,before);assert.deepEqual(result.sources,before.sources);assert.deepEqual(result.facts.map(f=>f.kind==='budget'?f.amount:null),[25,20]);assert.equal(result.questions[0].kind,'missing');assert.match(result.questions[0].text,/price per person/);assert.equal(sharedBudgetCeiling(result).amount,20);assert.equal(planningBudget(result).ceiling,20);assert.ok(result.facts.every(f=>!f.extraction?.reviewed));assert.equal(result.facts[0].extraction?.reportedStatus,'conflicting');
 assert.equal(sourceDisplayText(result.sources[0],result),'Alex: My firm budget is USD 25 per person.');assert.equal(nativeNames(`Member_${a.replaceAll('-','')}`, [{id:a,name:'Sam'},{id:b,name:'Sam'}]),'Sam');assert.equal(nativeNames(`Member_${a.replaceAll('-','')}`,[]),'Participant');
});
test('minima, exact amounts, totals, currencies and flexible preferences remain distinct',()=>{
 for(const [word,comparison,basis] of [['at least','minimum','per-person'],['exactly','exact','per-person'],['budget for the whole group','maximum','group-total']] as const){const s=fixture();s.sources[0].text=`${word} USD 25`;const f=s.facts[0];assert.ok(f.kind==='budget');assert.equal(budgetMeaning(f,s).comparison,comparison);assert.equal(budgetMeaning(f,s).basis,basis);assert.equal(normalizeNativeMeaning(s,[{id:a,displayName:'Alex'},{id:b,displayName:'Sam'}]).questions[0].kind,'conflict');}
 const mixed=fixture();const f=mixed.facts[0];assert.ok(f.kind==='budget');f.currency='CAD';assert.equal(sharedBudgetCeiling(mixed).amount,null);
 f.currency=null;mixed.sources[0].text='My budget is $25/person';assert.equal(budgetMeaning(f,mixed).currency,'USD');assert.equal(budgetMeaning(f,mixed).defaulted,true);assert.equal(f.currency,null);
 mixed.sources[0].text='My budget is CAD 25';assert.equal(budgetMeaning(f,mixed).currency,null);
 mixed.sources[0].text='My budget is $25, currency unknown';assert.equal(budgetMeaning(f,mixed).currency,null);
 f.amount=0;f.currency='USD';mixed.sources[0].text='My firm budget is USD 0.';assert.equal(sharedBudgetCeiling(normalizeNativeMeaning(mixed,[])).amount,0);f.amount=null;assert.equal(budgetMeaning(f,mixed).amount,null);
});
test('firm candidate costs compare each personal cap; a minimum is not a maximum',()=>{
 const price={amount:25,currency:'USD',basis:'per-person' as const,coverage:'total' as const};
 assert.equal(budgetCheck({price},{amount:20,currency:'USD'},'budget',true).status,'does-not-fit');
 assert.equal(budgetCheck({price},{amount:20,currency:'USD',comparison:'minimum'},'budget',true).status,'fits');
 assert.equal(budgetCheck({price},{amount:20,currency:'USD',comparison:'exact'},'budget',true).status,'does-not-fit');
 assert.equal(budgetCheck({price},{amount:20,currency:'USD',basis:'group-total'},'budget',true).status,'needs-checking');
});

import {assessIdeaOptions,ideaChoices,manualPlaces,cardFactText,GEMINI_MODEL} from '@fuzl/planning';
import {selectSuggestion} from './suggestion.js';

test('a same-person correction or a flexible preference cannot become a shared firm ceiling',()=>{
 const s=fixture();
 s.facts[1].subject={kind:'speaker',speakerId:s.speakers[0].id};
 assert.equal(normalizeNativeMeaning(s,[]).questions[0].kind,'conflict');
 const flexible=fixture();flexible.facts[1].strength='flexible';
 assert.equal(normalizeNativeMeaning(flexible,[]).questions[0].kind,'conflict');
 const f=flexible.facts[0];assert.ok(f.kind==='budget');f.currency=null;flexible.sources[0].text='My budget is $25.';
 assert.match(cardFactText(f,flexible),/\$25\/person.*USD default/);
});
test('native selector only sees candidate labels/window and cannot generate venue evidence or prices',async()=>{
 const summary=normalizeNativeMeaning(fixture(),[]);
 summary.facts.push({id:'flex',subject:{kind:'group'},kind:'preference',description:'quiet',strength:'flexible',status:'proposed',sourceIds:[]});
 const choices=assessIdeaOptions(manualPlaces(ideaChoices(summary,undefined,0).map(i=>i.candidate),new Date().toISOString()),summary);
 const signal=new AbortController().signal;
 const metrics:import("@fuzl/planning").AnalysisResponse["metrics"]={provider:'gemini' as const,model:GEMINI_MODEL,latencyMs:1,inputTokens:20,outputTokens:30,estimatedCostUsd:null};
 const {result}=await selectSuggestion(summary,choices,signal,async input=>{
   assert.deepEqual(Object.keys(input).sort(),['candidates','window']);
   assert.doesNotMatch(JSON.stringify(input),/Member_|Alex|Sam|USD|quiet|budget/i);
   return {id:input.candidates[0].id,metrics};
 });
 assert.equal(result.costPerPerson,null);assert.equal(result.date,null);
 assert.equal(result.activity,choices[0].candidate.name);assert.equal(summary.facts.at(-1)?.strength,'flexible');
 await assert.rejects(selectSuggestion(summary,choices,signal,async()=>({id:'fabricated',metrics})),/not available/);
});
