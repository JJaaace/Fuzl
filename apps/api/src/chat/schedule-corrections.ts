import {participantForFact,venueDateHints} from '@fuzl/planning';
import type {PlanningSummary,PlanningFact} from '@fuzl/planning';
import {citedCalendarDayCount,citedClockWindow} from '../extraction/schedule-window.js';
/** Reconcile a complete, explicit own-time correction within the working proposal only. */
export function reconcileNativeSchedules(input:PlanningSummary,sourceMap:Record<string,string>,messages:{id:string;memberId:string|null;sequence:number;body?:string|null;deletedAt?:Date|null}[],referenceDate:string){
 const summary=structuredClone(input),native=new Map(messages.map(message=>[message.id,message]));
 const evidence=(fact:PlanningFact)=>{
  if(!fact.id.startsWith('cf-')||!fact.sourceIds.length||fact.sourceIds.some(id=>!id.startsWith('cs-')))return null;
  const rows=fact.sourceIds.map(id=>native.get(sourceMap[id]));
  if(rows.some(row=>!row?.memberId)||new Set(rows.map(row=>row!.memberId)).size!==1)return null;
  const person=participantForFact(fact,summary);if(!person)return null;
  return{person,sender:rows[0]!.memberId,sequence:Math.max(...rows.map(row=>row!.sequence))};
 };
 // A model may omit a boundary even when the complete range was cited.
 // Recover only one missing endpoint from the same, current, unreviewed
 // participant fact. Recheck its source against the actual native messages.
 for (const fact of summary.facts) {
  const identity = evidence(fact);
  if (fact.kind !== 'schedule' || fact.status === 'conflicting' ||
      fact.extraction?.scope !== 'current' || fact.extraction.reviewed ||
      ((fact.startTime === null) === (fact.endTime === null)) || venueDateHints(fact, summary, referenceDate).length !== 1 ||
      !identity) continue;
  const quotes = fact.sourceIds.map(id => {
   const source = summary.sources.find(item => item.id === id);
   const message = native.get(sourceMap[id]);
   if (!source || !message?.body || message.deletedAt || !message.memberId) return null;
   const line = 'Member_' + message.memberId.replaceAll('-', '') + ': ' + JSON.stringify(message.body);
   const speaker = summary.speakers.find(item => item.id === source.speakerId);
   return source.speakerId === 'csp-' + message.memberId && speaker?.participantId === identity.person &&
    line.includes(source.text) ? source.text : null;
  });
  if (quotes.some(quote => quote === null)) continue;
  const cited = quotes.filter((quote): quote is string => quote !== null);
  // Multiple differently stated calendar days are ambiguous for repair. The
  // normal picker still shows their original facts for deliberate review.
  if (citedCalendarDayCount(cited) !== 1) continue;
  const range = citedClockWindow(cited);
  if (!range || (fact.startTime && fact.startTime !== range.start) ||
      (fact.endTime && fact.endTime !== range.end)) continue;
  fact.startTime = range.start;
  fact.endTime = range.end;
  const explanation = 'Both time boundaries are supported by the same cited window. ' + fact.extraction.uncertainty;
  if (explanation.length <= 600) fact.extraction.uncertainty = explanation;
 }
 for(const fact of summary.facts){
  if(fact.kind!=='schedule'||fact.extraction?.scope!=='current'||fact.status==='conflicting'||!fact.startTime||!fact.endTime||!venueDateHints(fact,summary,referenceDate).length)continue;
  const next=evidence(fact);if(!next)continue;
  const quotes=fact.sourceIds.map(id=>summary.sources.find(source=>source.id===id)?.text??'').join(' ');
  if(!/\b(?:ignore my old (?:time|availability)|my (?:new|updated) availability)\b/i.test(quotes))continue;
  for(const old of summary.facts){
   if(old===fact||old.kind!=='schedule'||old.extraction?.scope==='historical')continue;
   const previous=evidence(old);
   if(!previous||previous.person!==next.person||previous.sender!==next.sender||previous.sequence>=next.sequence)continue;
   old.extraction={reviewed:old.extraction?.reviewed??false,reportedStatus:old.extraction?.reportedStatus??old.status,supersedes:old.extraction?.supersedes??[],scope:'historical',uncertainty:'This sender explicitly replaced their earlier availability; the original source is retained.'};
   fact.extraction.supersedes=[...new Set([...fact.extraction.supersedes,old.id])];
  }
 }
 return summary;
}
