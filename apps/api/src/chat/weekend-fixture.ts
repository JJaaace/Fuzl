import { GEMINI_MODEL, analysisResponseSchema } from '@fuzl/planning';
import type { AnalysisRequest, PlanningFact } from '@fuzl/planning';
import { validateExtraction } from '../extraction/validate.js';

// Deidentified synthetic paraphrases of the nine-message Weekend test. Preserve
// its sender order, separate date/time citations, shared PM suffix, and caps.
export const weekendMessages = [
  [0, 'Let’s do something in Columbus OH Saturday Dec 26?'],
  [1, 'That works for me. Something indoors is a must.'],
  [0, 'I can do 2 to 4 pm eastern.'],
  [0, '$25 max each including fees.'],
  [1, 'I am free dec 26 from 2 to 4 pm.'],
  [1, 'I can only spend $20.'],
  [0, 'At most 30 minutes driving.'],
  [1, 'At most 30 minutes driving for me too.'],
  [1, 'Maybe something different from just getting food.'],
] as const;
export const weekendNow = Date.parse('2026-12-21T01:07:05.381Z');

export function weekendProviderOutput(input: AnalysisRequest, startTime: string | null) {
  const lines = input.conversation.split('\n');
  const labels = [lines[0], lines[1]].map(line => line.slice(0, line.indexOf(':')));
  const participants = labels.map((name, i) => ({id: 'p' + i, name}));
  const speakers = labels.map((label, i) => ({id: 's' + i, label, participantId: 'p' + i}));
  const sources = lines.map((text, i) => ({id: 'q' + (i+1), speakerId: 's' + weekendMessages[i][0], text}));
  const meta = (i: number, sourceIds: string[]) => ({
    subject: {kind:'participant' as const, participantId:'p'+i}, sourceIds,
    status: 'proposed' as const, strength:'firm' as const,
  });
  const facts: PlanningFact[] = [
    {...meta(0,['q1','q3']),id:'time-one',kind:'schedule',description:'Saturday Dec 26, 2 to 4 PM Eastern',exactDate:null,startTime,endTime:'16:00'},
    {...meta(1,['q5']),id:'time-two',kind:'schedule',description:'Dec 26, 2 to 4 PM',exactDate:null,startTime,endTime:'16:00',status:'confirmed'},
    {...meta(1,['q2']),id:'indoor',kind:'preference',description:'Something indoors is a must'},
    {...meta(0,['q4']),id:'budget-one',kind:'budget',amount:25,currency:null},
    {...meta(1,['q6']),id:'budget-two',kind:'budget',amount:20,currency:null},
    {...meta(0,['q7']),id:'travel-one',kind:'travel',maxMinutes:30,mode:'Driving',comparison:'at-most'},
    {...meta(1,['q8']),id:'travel-two',kind:'travel',maxMinutes:30,mode:'Driving',comparison:'at-most'},
    {...meta(1,['q9']),id:'preference',kind:'activity',description:'Something different from just getting food',strength:'flexible',status:'tentative'},
  ];
  return {participants,speakers,sources,questions:[],facts:facts.map(fact=>({
    fact,scope:'current' as const,uncertainty:'Review the source.',supersedes:[],
  }))};
}
export function weekendExtraction(input: AnalysisRequest,startTime:string|null){
  const result=validateExtraction(weekendProviderOutput(input,startTime),input);
  return analysisResponseSchema.parse({...result,metrics:{provider:'gemini',model:GEMINI_MODEL,latencyMs:1,inputTokens:null,outputTokens:null,estimatedCostUsd:null}});
}
