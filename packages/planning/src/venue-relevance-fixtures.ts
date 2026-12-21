import { emptySummary } from './model.js';
import type { PlanningSummary } from './model.js';
import { localParts } from './place-location.js';

export const venueScenarios = ['open', 'non-food', 'specific', 'flexible', 'no-match'] as const;
export type VenueScenario = typeof venueScenarios[number];
export function venueRelevanceFixture(scenario: VenueScenario): PlanningSummary {
  const today=localParts(Date.now(),'America/New_York').date;
  const date=new Date(Date.parse(today+'T12:00:00Z')+86400000).toISOString().slice(0,10);
  const description = scenario === 'non-food' ? 'Something indoors, creative if possible, not just food.' : scenario === 'open' ? 'Something fun, not too loud, somewhere different.' :
    scenario === 'flexible' ? 'A history museum could be fun, but we are open to other ideas.' : 'Must be a history museum.';
  return { ...emptySummary(), sources:[{id:'scenario',speakerId:'s0',text:description+` Under USD 25 per person. Proposed ${date} from 13:00 to 14:00 America/New_York.`}],
    speakers:[{id:'s0',label:'Synthetic organizer',participantId:null}],
    facts:[{id:'scenario-activity',kind:scenario==='open'||scenario==='non-food'?'preference':'activity',description,
      subject:{kind:'group'},status:'proposed',strength:scenario==='open'||scenario==='non-food'||scenario==='flexible'?'flexible':'firm',sourceIds:['scenario']},
    {id:'scenario-budget',kind:'budget',subject:{kind:'group'},status:'confirmed',strength:'firm',sourceIds:['scenario'],amount:25,currency:'USD'},
    {id:'scenario-time',kind:'schedule',subject:{kind:'group'},status:'proposed',strength:'flexible',sourceIds:['scenario'],description:'Synthetic future window',exactDate:date,startTime:'13:00',endTime:'14:00'}] };
}
