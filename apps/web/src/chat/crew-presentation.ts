import {cardFactText,participantForFact} from '@fuzl/planning';
import type {ChatMember,ChatThread,PlanningFact,PlanningSummary} from '@fuzl/planning';
import {personAccent} from '../planning/peoplePresentation';
import {compactFactText} from '../planning/planPresentation';
export const CREW_MOTION={arrival:420,stagger:90,burst:600,fire:400,panel:280,copy:2000,particles:9,ease:'cubic-bezier(.22,1,.36,1)'} as const;
export const CREW_COLORS={sky:'#191725',ground:'#302326',ivory:'#F5F0E7',red:'#FF4D3D',orange:'#FF8A2B',yellow:'#FFD23F'} as const;
export {personAccent};
export function memberFacts(thread:ChatThread,member:ChatMember){return thread.sharedSummary.facts.filter(fact=>fact.extraction?.scope!=='historical'&&['schedule','budget','travel','preference'].includes(fact.kind)&&participantForFact(fact,thread.sharedSummary)===(member.planningParticipantId??member.id));}
export function crewStatus(thread:ChatThread,member:ChatMember){
 if(!member.active)return {label:'Access ended',kind:'ended' as const};
 const availability=memberFacts(thread,member).filter(f=>f.kind==='schedule');
 if(!availability.length)return {label:'Availability unknown',kind:'unknown' as const};
 if(availability.some(f=>f.status==='conflicting'))return {label:'Dates need review',kind:'unknown' as const};
 if(availability.every(f=>f.status==='confirmed'&&(!f.extraction||f.extraction.reviewed)))return {label:'Availability shared',kind:'available' as const};
 return {label:'Tentative availability',kind:'unknown' as const};
}
export function crewFactLabel(fact:PlanningFact,summary?:PlanningSummary){return fact.kind==='budget'?cardFactText(fact,summary):compactFactText(fact);}
export function crewFactStatus(fact:PlanningFact){return [fact.extraction&&!fact.extraction.reviewed?'AI claim — unreviewed':fact.status==='conflicting'?'Needs review':fact.status==='tentative'?'Tentative':fact.status==='proposed'?'Proposed':'Confirmed',fact.strength==='firm'?'Firm':fact.strength==='flexible'?'Flexible':null].filter(Boolean).join(' · ');}
